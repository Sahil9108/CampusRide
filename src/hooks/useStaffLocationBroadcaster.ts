import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearActiveTripFromStorage,
  loadActiveTripFromStorage,
  saveActiveTripToStorage,
  shouldAutoResumeTrip,
  type PersistedActiveTrip,
} from '../lib/active-trip';
import { evaluateTelemetryFix } from '../lib/cbpms-production';
import { getBusFromDatabase, publishBusLocation } from '../services/firestore-service';
import { publishDualSourcePingToRtdb } from '../services/production-service';
import type { BusRecord, RouteRecord, UserAccount, UserRole } from '../types/cbpms';
import type { TelemetrySourceRole } from '../types/production';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

const HEARTBEAT_CHECK_INTERVAL_MS = 30_000;
const HEARTBEAT_STALE_GAP_MS = 25_000;

export interface UseStaffLocationBroadcasterOptions {
  account: UserAccount | null;
  userRole: UserRole;
  sourceRole: TelemetrySourceRole;
  assignedBusNumbers: string[];
  buses: BusRecord[];
  routes: RouteRecord[];
  selectedBus: BusRecord | null;
  linkedRoute?: RouteRecord;
  fleetInDatabase?: boolean;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export interface StaffBroadcasterTelemetry {
  lat: number;
  lng: number;
  accuracyM: number;
  speedKmh: number;
  headingDeg: number;
  sentAtMs: number;
  transport: 'RTDB' | 'FIRESTORE';
}

export interface ActiveTripMeta {
  busId: string;
  busNumber: string;
  routeId: string;
  routeName: string;
  sourceRole: TelemetrySourceRole;
  startedAt: string;
}

export interface StaffLocationBroadcasterController {
  tripActive: boolean;
  starting: boolean;
  stopping: boolean;
  resumedFromBackground: boolean;
  activeTripMeta: ActiveTripMeta | null;
  lastError: string;
  setLastError: (msg: string) => void;
  writesSent: number;
  filteredCount: number;
  lastTelemetry: StaffBroadcasterTelemetry | null;
  startTrip: () => Promise<void>;
  stopTrip: (opts?: { silent?: boolean }) => Promise<void>;
}

export function useStaffLocationBroadcaster({
  account,
  userRole,
  sourceRole,
  assignedBusNumbers,
  buses,
  routes,
  selectedBus,
  linkedRoute,
  fleetInDatabase = true,
  onNotify,
}: UseStaffLocationBroadcasterOptions): StaffLocationBroadcasterController {
  const [tripActive, setTripActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [resumedFromBackground, setResumedFromBackground] = useState(false);
  const [activeTripMeta, setActiveTripMeta] = useState<ActiveTripMeta | null>(null);
  const [lastError, setLastError] = useState('');
  const [writesSent, setWritesSent] = useState(0);
  const [filteredCount, setFilteredCount] = useState(0);
  const [lastTelemetry, setLastTelemetry] = useState<StaffBroadcasterTelemetry | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const lastAcceptedRef = useRef<{ lat: number; lng: number; updatedAtMs: number } | null>(null);
  const lastTelemetryRef = useRef<StaffBroadcasterTelemetry | null>(null);
  const startedAtRef = useRef<string>('');
  const activeTripRef = useRef<ActiveTripMeta | null>(null);
  const tripActiveRef = useRef(false);
  const isMountedRef = useRef(true);
  const autoResumedUidRef = useRef<string | null>(null);

  // Keep latest callbacks/identity in refs so watchers never tear down unexpectedly
  const accountRef = useRef<UserAccount | null>(account);
  const onNotifyRef = useRef(onNotify);

  useEffect(() => {
    accountRef.current = account;
  }, [account]);

  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined' || wakeLockRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    try {
      const navWithWakeLock = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (navWithWakeLock.wakeLock) {
        const sentinel = await navWithWakeLock.wakeLock.request('screen');
        wakeLockRef.current = sentinel;
      }
    } catch {
      // Unsupported or blocked by browser power policy
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // Ignore Wake Lock release errors
      }
      wakeLockRef.current = null;
    }
  }, []);

  const clearWatcherAndHeartbeat = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (heartbeatTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }, []);

  // Only called when the driver/conductor explicitly turns tracking OFF (or signs out).
  // Never called on component unmount, pagehide, or tab close.
  const pushInactiveMarker = useCallback(async (meta: ActiveTripMeta | null, lastCoords: { lat: number; lng: number } | null) => {
    const currentAccount = accountRef.current;
    if (!currentAccount || !meta || !lastCoords) return;
    const accuracyM = lastTelemetryRef.current?.accuracyM ?? 0;
    try {
      const wroteRtdb = await publishDualSourcePingToRtdb({
        sourceRole: meta.sourceRole,
        busId: meta.busId,
        busNumber: meta.busNumber,
        routeId: meta.routeId,
        routeName: meta.routeName,
        uid: currentAccount.uid,
        displayName: currentAccount.fullName,
        lat: lastCoords.lat,
        lng: lastCoords.lng,
        accuracyMeters: accuracyM,
        speedKmh: 0,
        headingDeg: -1,
        tripActive: false,
        updatedAtMs: Date.now(),
      }).catch(() => false);

      if (!wroteRtdb) {
        await publishBusLocation({
          busId: meta.busId,
          busNumber: meta.busNumber,
          routeId: meta.routeId,
          routeName: meta.routeName,
          driverUid: currentAccount.uid,
          driverName: currentAccount.fullName,
          lat: lastCoords.lat,
          lng: lastCoords.lng,
          accuracyM,
          speedKmh: 0,
          headingDeg: -1,
          isSharing: false,
          startedAt: meta.startedAt || new Date().toISOString(),
        });
      }
    } catch {
      // Best-effort offline marker
    }
  }, []);

  const persistSnapshot = useCallback(
    (
      meta: ActiveTripMeta,
      coords?: { lat: number; lng: number; accuracyM: number; speedKmh: number; headingDeg: number; updatedAtMs: number },
    ) => {
      const currentAccount = accountRef.current;
      if (!currentAccount) return;
      const existing = loadActiveTripFromStorage();
      const record: PersistedActiveTrip = {
        uid: currentAccount.uid,
        busId: meta.busId,
        busNumber: meta.busNumber,
        routeId: meta.routeId,
        routeName: meta.routeName,
        sourceRole: meta.sourceRole,
        startedAt: meta.startedAt,
        lastLat: coords ? coords.lat : existing?.busId === meta.busId ? existing.lastLat : null,
        lastLng: coords ? coords.lng : existing?.busId === meta.busId ? existing.lastLng : null,
        lastAccuracyM: coords ? coords.accuracyM : existing?.lastAccuracyM ?? 0,
        lastSpeedKmh: coords ? coords.speedKmh : existing?.lastSpeedKmh ?? 0,
        lastHeadingDeg: coords ? coords.headingDeg : existing?.lastHeadingDeg ?? -1,
        lastUpdatedAtMs: coords ? coords.updatedAtMs : existing?.lastUpdatedAtMs ?? null,
      };
      saveActiveTripToStorage(record);
    },
    [],
  );

  const handlePositionFix = useCallback(
    (position: GeolocationPosition, forceHeartbeat = false) => {
      const currentAccount = accountRef.current;
      const meta = activeTripRef.current;
      if (!isMountedRef.current || !currentAccount || !meta) return;

      const { latitude, longitude, accuracy, speed, heading } = position.coords;
      const nowMs = Date.now();
      const reportedSpeedKmh =
        typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? speed * 3.6 : undefined;
      const headingDeg =
        typeof heading === 'number' && Number.isFinite(heading) && heading >= 0 && heading <= 360
          ? Math.round(heading)
          : -1;

      setStarting(false);
      tripActiveRef.current = true;
      setTripActive(true);

      const evaluation = evaluateTelemetryFix(
        forceHeartbeat ? null : lastAcceptedRef.current,
        {
          lat: latitude,
          lng: longitude,
          accuracyMeters: accuracy || 0,
          reportedSpeedKmh,
          nowMs,
        },
      );

      if (!evaluation.accept) {
        if (evaluation.reason === 'LOW_ACCURACY' || evaluation.reason === 'SPEED_SPIKE') {
          setFilteredCount((c) => c + 1);
        }
        return;
      }

      lastAcceptedRef.current = { lat: latitude, lng: longitude, updatedAtMs: nowMs };

      void (async () => {
        const usedRtdb = await publishDualSourcePingToRtdb({
          sourceRole: meta.sourceRole,
          busId: meta.busId,
          busNumber: meta.busNumber,
          routeId: meta.routeId,
          routeName: meta.routeName,
          uid: currentAccount.uid,
          displayName: currentAccount.fullName,
          lat: Number(latitude.toFixed(6)),
          lng: Number(longitude.toFixed(6)),
          accuracyMeters: Math.round(accuracy || 0),
          speedKmh: evaluation.computedSpeedKmh,
          headingDeg,
          tripActive: true,
          updatedAtMs: nowMs,
        }).catch(() => false);

        if (!usedRtdb) {
          await publishBusLocation({
            busId: meta.busId,
            busNumber: meta.busNumber,
            routeId: meta.routeId,
            routeName: meta.routeName,
            driverUid: currentAccount.uid,
            driverName: `${currentAccount.fullName} (${meta.sourceRole === 'conductor' ? 'Conductor Backup' : 'Driver'})`,
            lat: latitude,
            lng: longitude,
            accuracyM: accuracy || 0,
            speedKmh: evaluation.computedSpeedKmh,
            headingDeg,
            isSharing: true,
            startedAt: meta.startedAt,
          });
        }

        const telemetry: StaffBroadcasterTelemetry = {
          lat: latitude,
          lng: longitude,
          accuracyM: Math.round(accuracy || 0),
          speedKmh: evaluation.computedSpeedKmh,
          headingDeg,
          sentAtMs: nowMs,
          transport: usedRtdb ? 'RTDB' : 'FIRESTORE',
        };
        lastTelemetryRef.current = telemetry;
        persistSnapshot(meta, {
          lat: latitude,
          lng: longitude,
          accuracyM: telemetry.accuracyM,
          speedKmh: telemetry.speedKmh,
          headingDeg,
          updatedAtMs: nowMs,
        });

        if (isMountedRef.current) {
          setWritesSent((c) => c + 1);
          setLastTelemetry(telemetry);
        }
      })().catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('permission') || msg.includes('insufficient')) {
          clearWatcherAndHeartbeat();
          void releaseWakeLock();
          clearActiveTripFromStorage();
          tripActiveRef.current = false;
          activeTripRef.current = null;
          if (isMountedRef.current) {
            setTripActive(false);
            setActiveTripMeta(null);
            setStarting(false);
            const friendly =
              'Permission denied by database rules. Make sure this bus is initialized in Manage Buses (Admin) and assigned to your staff account.';
            setLastError(friendly);
            onNotifyRef.current('error', friendly);
          }
        } else if (isMountedRef.current) {
          setLastError('Waiting for stable internet connection to publish GPS update...');
        }
      });
    },
    [clearWatcherAndHeartbeat, persistSnapshot, releaseWakeLock],
  );

  const attachWatchers = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    clearWatcherAndHeartbeat();

    const watchId = navigator.geolocation.watchPosition(
      (position) => handlePositionFix(position, false),
      (geoErr) => {
        if (!isMountedRef.current) return;
        const msg =
          geoErr.code === geoErr.PERMISSION_DENIED
            ? 'Location permission denied. Enable GPS access for this browser site and try again.'
            : geoErr.code === geoErr.POSITION_UNAVAILABLE
              ? 'Unable to read GPS signal. Move near an open sky or check device location services.'
              : 'GPS fix timed out. Retrying automatically...';
        setLastError(msg);
        setStarting(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          clearWatcherAndHeartbeat();
          void releaseWakeLock();
          clearActiveTripFromStorage();
          const meta = activeTripRef.current;
          const last = lastAcceptedRef.current;
          void pushInactiveMarker(meta, last);
          tripActiveRef.current = false;
          activeTripRef.current = null;
          setTripActive(false);
          setActiveTripMeta(null);
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
    watchIdRef.current = watchId;

    // Stationary/background heartbeat: keep the bus LIVE while the tab stays open or minimized
    if (typeof window !== 'undefined') {
      heartbeatTimerRef.current = window.setInterval(() => {
        if (!tripActiveRef.current || !navigator.geolocation) return;
        const lastMs = lastAcceptedRef.current?.updatedAtMs ?? 0;
        if (Date.now() - lastMs < HEARTBEAT_STALE_GAP_MS) return;
        navigator.geolocation.getCurrentPosition(
          (pos) => handlePositionFix(pos, true),
          () => {
            // Keep trip active even if a single heartbeat fix fails
          },
          { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
        );
      }, HEARTBEAT_CHECK_INTERVAL_MS);
    }
  }, [clearWatcherAndHeartbeat, handlePositionFix, pushInactiveMarker, releaseWakeLock]);

  // Re-acquire Wake Lock and request an immediate GPS fix when the driver returns to the tab
  useEffect(() => {
    isMountedRef.current = true;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && tripActiveRef.current) {
        wakeLockRef.current = null;
        void acquireWakeLock();
        if (typeof navigator !== 'undefined' && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) => handlePositionFix(pos, true),
            () => {
              // Silent retry on next watch tick
            },
            { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
          );
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      isMountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      // IMPORTANT: Do NOT write isSharing: false on unmount/tab close so the bus
      // remains marked ACTIVE on the website until the driver explicitly turns it OFF.
      clearWatcherAndHeartbeat();
      void releaseWakeLock();
    };
  }, [acquireWakeLock, clearWatcherAndHeartbeat, handlePositionFix, releaseWakeLock]);

  // Auto-resume an active trip when the driver/conductor reopens the website or refreshes
  useEffect(() => {
    if (!account) {
      autoResumedUidRef.current = null;
      return;
    }
    if (autoResumedUidRef.current === account.uid) return;
    if (buses.length === 0) return;
    if (userRole === 'STAFF' && assignedBusNumbers.length === 0) return;

    const saved = loadActiveTripFromStorage();
    autoResumedUidRef.current = account.uid;

    if (!shouldAutoResumeTrip(saved, account.uid, userRole, assignedBusNumbers) || !saved) {
      return;
    }

    const matchingBus = buses.find((b) => b.id === saved.busId || b.busNumber === saved.busNumber);
    const matchingRoute = routes.find(
      (r) => r.id === saved.routeId || r.busId === saved.busId || r.busNumber === saved.busNumber,
    );

    const meta: ActiveTripMeta = {
      busId: matchingBus?.id ?? saved.busId,
      busNumber: matchingBus?.busNumber ?? saved.busNumber,
      routeId: matchingRoute?.id ?? saved.routeId,
      routeName: matchingRoute?.routeName ?? saved.routeName,
      sourceRole: saved.sourceRole,
      startedAt: saved.startedAt,
    };

    activeTripRef.current = meta;
    startedAtRef.current = saved.startedAt;
    tripActiveRef.current = true;
    setActiveTripMeta(meta);
    setTripActive(true);
    setResumedFromBackground(true);

    if (saved.lastLat !== null && saved.lastLng !== null) {
      lastAcceptedRef.current = {
        lat: saved.lastLat,
        lng: saved.lastLng,
        updatedAtMs: saved.lastUpdatedAtMs ?? 0,
      };
      const restored: StaffBroadcasterTelemetry = {
        lat: saved.lastLat,
        lng: saved.lastLng,
        accuracyM: saved.lastAccuracyM,
        speedKmh: saved.lastSpeedKmh,
        headingDeg: saved.lastHeadingDeg,
        sentAtMs: saved.lastUpdatedAtMs ?? Date.now(),
        transport: 'FIRESTORE',
      };
      lastTelemetryRef.current = restored;
      setLastTelemetry(restored);
    }

    if (fleetInDatabase && typeof navigator !== 'undefined' && navigator.geolocation && window.isSecureContext) {
      void acquireWakeLock();
      attachWatchers();
      onNotifyRef.current('info', `Resumed active GPS tracking for ${meta.busNumber}.`);
    }
  }, [account, acquireWakeLock, assignedBusNumbers, attachWatchers, buses, fleetInDatabase, routes, userRole]);

  const stopTrip = useCallback(
    async (opts?: { silent?: boolean }) => {
      setStopping(true);
      clearWatcherAndHeartbeat();
      await releaseWakeLock();

      const saved = loadActiveTripFromStorage();
      const meta: ActiveTripMeta | null =
        activeTripRef.current ??
        (saved
          ? {
              busId: saved.busId,
              busNumber: saved.busNumber,
              routeId: saved.routeId,
              routeName: saved.routeName,
              sourceRole: saved.sourceRole,
              startedAt: saved.startedAt,
            }
          : null);

      const lastCoords =
        lastAcceptedRef.current ??
        (saved && saved.lastLat !== null && saved.lastLng !== null
          ? { lat: saved.lastLat, lng: saved.lastLng }
          : null);

      await pushInactiveMarker(meta, lastCoords);
      clearActiveTripFromStorage();

      activeTripRef.current = null;
      lastAcceptedRef.current = null;
      lastTelemetryRef.current = null;
      tripActiveRef.current = false;

      if (isMountedRef.current) {
        setTripActive(false);
        setActiveTripMeta(null);
        setResumedFromBackground(false);
        setStarting(false);
        setStopping(false);
        setLastError('');
        if (!opts?.silent && meta) {
          onNotifyRef.current(
            'info',
            `GPS tracking for ${meta.busNumber} (${meta.sourceRole}) turned off. Bus is now offline.`,
          );
        }
      }
    },
    [clearWatcherAndHeartbeat, pushInactiveMarker, releaseWakeLock],
  );

  const startTrip = useCallback(async () => {
    const currentAccount = accountRef.current;
    if (!currentAccount) {
      setLastError('Sign in with an authorized staff or admin account to share GPS.');
      return;
    }
    if (!selectedBus) {
      setLastError('Select a bus before starting location sharing.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLastError('This browser does not support mobile GPS geolocation.');
      return;
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setLastError('Live GPS requires a secure HTTPS connection.');
      return;
    }

    setLastError('');
    setStarting(true);
    setResumedFromBackground(false);

    const dbBus = await getBusFromDatabase(selectedBus.id);
    if (!dbBus) {
      const msg =
        userRole === 'ADMIN'
          ? `Bus ${selectedBus.busNumber} is not saved in the database yet. Click "Initialize Fleet in Database" above and try again.`
          : `Bus ${selectedBus.busNumber} has not been initialized in the database yet. Ask an administrator to initialize the fleet first.`;
      setStarting(false);
      setLastError(msg);
      onNotifyRef.current('error', msg);
      return;
    }

    if (userRole === 'STAFF' && !assignedBusNumbers.includes(dbBus.busNumber)) {
      const caseMatch = assignedBusNumbers.some(
        (n) => n.trim().toUpperCase() === dbBus.busNumber.trim().toUpperCase(),
      );
      const msg = caseMatch
        ? `Assigned bus formatting mismatch (${assignedBusNumbers.join(', ')} vs ${dbBus.busNumber}). Ask an admin to click Edit Buses → Save in Settings & Logs.`
        : `Your staff account is not actively assigned to ${dbBus.busNumber}. Ask an admin to assign ${dbBus.busNumber} in Settings & Logs.`;
      setStarting(false);
      setLastError(msg);
      onNotifyRef.current('error', msg);
      return;
    }

    const startedAt = new Date().toISOString();
    const meta: ActiveTripMeta = {
      busId: selectedBus.id,
      busNumber: dbBus.busNumber,
      routeId: linkedRoute?.id ?? '',
      routeName: linkedRoute?.routeName ?? '',
      sourceRole,
      startedAt,
    };

    setWritesSent(0);
    setFilteredCount(0);
    lastAcceptedRef.current = null;
    lastTelemetryRef.current = null;
    startedAtRef.current = startedAt;
    activeTripRef.current = meta;
    tripActiveRef.current = true;
    setActiveTripMeta(meta);
    persistSnapshot(meta);

    await acquireWakeLock();
    attachWatchers();
  }, [acquireWakeLock, assignedBusNumbers, attachWatchers, linkedRoute, persistSnapshot, selectedBus, sourceRole, userRole]);

  return {
    tripActive,
    starting,
    stopping,
    resumedFromBackground,
    activeTripMeta,
    lastError,
    setLastError,
    writesSent,
    filteredCount,
    lastTelemetry,
    startTrip,
    stopTrip,
  };
}
