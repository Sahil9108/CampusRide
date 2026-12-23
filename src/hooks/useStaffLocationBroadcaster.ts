import { useCallback, useEffect, useRef, useState } from 'react';
import { evaluateTelemetryFix } from '../lib/cbpms-production';
import { getBusFromDatabase, publishBusLocation } from '../services/firestore-service';
import { publishDualSourcePingToRtdb } from '../services/production-service';
import type { BusRecord, RouteRecord, UserAccount, UserRole } from '../types/cbpms';
import type { TelemetrySourceRole } from '../types/production';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

export interface UseStaffLocationBroadcasterOptions {
  account: UserAccount;
  userRole: UserRole;
  sourceRole: TelemetrySourceRole;
  assignedBusNumbers: string[];
  selectedBus: BusRecord | null;
  linkedRoute?: RouteRecord;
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

export function useStaffLocationBroadcaster({
  account,
  userRole,
  sourceRole,
  assignedBusNumbers,
  selectedBus,
  linkedRoute,
  onNotify,
}: UseStaffLocationBroadcasterOptions) {
  const [tripActive, setTripActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [lastError, setLastError] = useState('');
  const [writesSent, setWritesSent] = useState(0);
  const [filteredCount, setFilteredCount] = useState(0);
  const [lastTelemetry, setLastTelemetry] = useState<StaffBroadcasterTelemetry | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const lastAcceptedRef = useRef<{ lat: number; lng: number; updatedAtMs: number } | null>(null);
  const startedAtRef = useRef<string>('');
  const activeBusRef = useRef<{ bus: BusRecord; route?: RouteRecord } | null>(null);
  const isMountedRef = useRef(true);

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

  const clearWatcher = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const pushInactiveMarker = useCallback(async () => {
    const active = activeBusRef.current;
    const last = lastAcceptedRef.current;
    if (!active || !last) return;
    try {
      const wroteRtdb = await publishDualSourcePingToRtdb({
        sourceRole,
        busId: active.bus.id,
        busNumber: active.bus.busNumber,
        routeId: active.route?.id ?? '',
        routeName: active.route?.routeName ?? '',
        uid: account.uid,
        displayName: account.fullName,
        lat: last.lat,
        lng: last.lng,
        accuracyMeters: lastTelemetry?.accuracyM ?? 0,
        speedKmh: 0,
        headingDeg: -1,
        tripActive: false,
        updatedAtMs: Date.now(),
      });
      if (!wroteRtdb) {
        await publishBusLocation({
          busId: active.bus.id,
          busNumber: active.bus.busNumber,
          routeId: active.route?.id ?? '',
          routeName: active.route?.routeName ?? '',
          driverUid: account.uid,
          driverName: account.fullName,
          lat: last.lat,
          lng: last.lng,
          accuracyM: lastTelemetry?.accuracyM ?? 0,
          speedKmh: 0,
          headingDeg: -1,
          isSharing: false,
          startedAt: startedAtRef.current || new Date().toISOString(),
        });
      }
    } catch {
      // Best-effort offline marker
    }
  }, [account.fullName, account.uid, lastTelemetry?.accuracyM, sourceRole]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearWatcher();
      void releaseWakeLock();
      void pushInactiveMarker();
    };
  }, [clearWatcher, pushInactiveMarker, releaseWakeLock]);

  const stopTrip = useCallback(async () => {
    setStopping(true);
    clearWatcher();
    await releaseWakeLock();
    await pushInactiveMarker();
    activeBusRef.current = null;
    lastAcceptedRef.current = null;
    if (isMountedRef.current) {
      setTripActive(false);
      setStopping(false);
      onNotify('info', `Live GPS sharing (${sourceRole}) stopped.`);
    }
  }, [clearWatcher, onNotify, pushInactiveMarker, releaseWakeLock, sourceRole]);

  const startTrip = useCallback(async () => {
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

    const dbBus = await getBusFromDatabase(selectedBus.id);
    if (!dbBus) {
      const msg =
        userRole === 'ADMIN'
          ? `Bus ${selectedBus.busNumber} is not saved in the database yet. Click "Initialize Fleet in Database" above and try again.`
          : `Bus ${selectedBus.busNumber} has not been initialized in the database yet. Ask an administrator to initialize the fleet first.`;
      setStarting(false);
      setLastError(msg);
      onNotify('error', msg);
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
      onNotify('error', msg);
      return;
    }

    const verifiedBus: BusRecord = { ...selectedBus, busNumber: dbBus.busNumber };
    setWritesSent(0);
    setFilteredCount(0);
    lastAcceptedRef.current = null;
    startedAtRef.current = new Date().toISOString();
    activeBusRef.current = { bus: verifiedBus, route: linkedRoute };

    try {
      const navWithWakeLock = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (navWithWakeLock.wakeLock) {
        wakeLockRef.current = await navWithWakeLock.wakeLock.request('screen');
      }
    } catch {
      // Unsupported or blocked by browser power policy
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (!isMountedRef.current) return;
        const { latitude, longitude, accuracy, speed, heading } = position.coords;
        const nowMs = Date.now();
        const reportedSpeedKmh =
          typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? speed * 3.6 : undefined;
        const headingDeg =
          typeof heading === 'number' && Number.isFinite(heading) && heading >= 0 && heading <= 360
            ? Math.round(heading)
            : -1;

        setStarting(false);
        setTripActive(true);

        const evaluation = evaluateTelemetryFix(lastAcceptedRef.current, {
          lat: latitude,
          lng: longitude,
          accuracyMeters: accuracy || 0,
          reportedSpeedKmh,
          nowMs,
        });

        if (!evaluation.accept) {
          if (evaluation.reason === 'LOW_ACCURACY' || evaluation.reason === 'SPEED_SPIKE') {
            setFilteredCount((c) => c + 1);
          }
          return;
        }

        lastAcceptedRef.current = { lat: latitude, lng: longitude, updatedAtMs: nowMs };

        void (async () => {
          const usedRtdb = await publishDualSourcePingToRtdb({
            sourceRole,
            busId: verifiedBus.id,
            busNumber: verifiedBus.busNumber,
            routeId: linkedRoute?.id ?? '',
            routeName: linkedRoute?.routeName ?? '',
            uid: account.uid,
            displayName: account.fullName,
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
              busId: verifiedBus.id,
              busNumber: verifiedBus.busNumber,
              routeId: linkedRoute?.id ?? '',
              routeName: linkedRoute?.routeName ?? '',
              driverUid: account.uid,
              driverName: `${account.fullName} (${sourceRole === 'conductor' ? 'Conductor Backup' : 'Driver'})`,
              lat: latitude,
              lng: longitude,
              accuracyM: accuracy || 0,
              speedKmh: evaluation.computedSpeedKmh,
              headingDeg,
              isSharing: true,
              startedAt: startedAtRef.current,
            });
          }

          if (isMountedRef.current) {
            setWritesSent((c) => c + 1);
            setLastTelemetry({
              lat: latitude,
              lng: longitude,
              accuracyM: Math.round(accuracy || 0),
              speedKmh: evaluation.computedSpeedKmh,
              headingDeg,
              sentAtMs: nowMs,
              transport: usedRtdb ? 'RTDB' : 'FIRESTORE',
            });
          }
        })().catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          clearWatcher();
          void releaseWakeLock();
          activeBusRef.current = null;
          if (isMountedRef.current) {
            setTripActive(false);
            setStarting(false);
            const friendly =
              msg.includes('permission') || msg.includes('insufficient')
                ? 'Permission denied by database rules. Make sure this bus is initialized in Manage Buses (Admin) and assigned to your staff account.'
                : 'Could not publish GPS update to CampusRide. Check your internet connection and try again.';
            setLastError(friendly);
            onNotify('error', friendly);
          }
        });
      },
      (geoErr) => {
        if (!isMountedRef.current) return;
        const msg =
          geoErr.code === geoErr.PERMISSION_DENIED
            ? 'Location permission denied. Enable GPS access for this browser site and try again.'
            : geoErr.code === geoErr.POSITION_UNAVAILABLE
              ? 'Unable to read GPS signal. Move near an open sky or check device location services.'
              : 'GPS fix timed out. Please wait a moment and try again.';
        setLastError(msg);
        setStarting(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          clearWatcher();
          void releaseWakeLock();
          setTripActive(false);
          activeBusRef.current = null;
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );

    watchIdRef.current = watchId;
  }, [account.fullName, account.uid, assignedBusNumbers, clearWatcher, linkedRoute, onNotify, releaseWakeLock, selectedBus, sourceRole, userRole]);

  return {
    tripActive,
    starting,
    stopping,
    lastError,
    setLastError,
    writesSent,
    filteredCount,
    lastTelemetry,
    startTrip,
    stopTrip,
  };
}
