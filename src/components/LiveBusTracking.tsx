import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Bus,
  Crosshair,
  Database,
  LocateFixed,
  Navigation,
  Radio,
  Square,
} from 'lucide-react';
import {
  canRoleShareBusLocation,
  extractTimestampMs,
  formatDistanceKm,
  formatRelativeAge,
  haversineDistanceKm,
  validateCoordinates,
} from '../lib/cbpms-logic';
import {
  getDisplayTrackingStatus,
  type DisplayTrackingStatus,
} from '../lib/active-trip';
import {
  pickActiveBusPing,
} from '../lib/cbpms-production';
import {
  seedSampleFleetAndRoutes,
  subscribeToBusLocations,
} from '../services/firestore-service';
import { subscribeToDualSourcePings } from '../services/production-service';
import {
  useStaffLocationBroadcaster,
  type StaffLocationBroadcasterController,
} from '../hooks/useStaffLocationBroadcaster';
import type { LiveSourcePing, TelemetrySourceRole } from '../types/production';
import type {
  BusLocationRecord,
  BusPassRecord,
  BusRecord,
  RouteRecord,
  StaffMember,
  UserAccount,
  UserRole,
} from '../types/cbpms';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

// Neutral regional fallback camera (no place markers rendered until live GPS arrives)
const REGIONAL_FALLBACK_CENTER = { lat: 22.0, lng: 79.0 };
const REGIONAL_FALLBACK_ZOOM = 5;

const FRESHNESS_STYLES: Record<DisplayTrackingStatus, { text: string; colorClass: string; pinBg: string; pinBorder: string; pinGlyph: string }> = {
  LIVE: {
    text: 'LIVE',
    colorClass: 'text-[#22C55E]',
    pinBg: '#00E5FF',
    pinBorder: '#083344',
    pinGlyph: '#080B18',
  },
  ACTIVE_BG: {
    text: 'ACTIVE (BG)',
    colorClass: 'text-[#F59E0B]',
    pinBg: '#F59E0B',
    pinBorder: '#451A03',
    pinGlyph: '#080B18',
  },
  OFFLINE: {
    text: 'OFFLINE',
    colorClass: 'text-[#AAB4CC]',
    pinBg: '#475569',
    pinBorder: '#1E293B',
    pinGlyph: '#E2E8F0',
  },
};

function getGeolocationErrorMessage(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'Location permission denied. Enable GPS access for this browser site and try again.';
    case error.POSITION_UNAVAILABLE:
      return 'Unable to read GPS signal. Move near an open sky or check device location services.';
    case error.TIMEOUT:
      return 'GPS fix timed out. Please wait a moment and try again.';
    default:
      return 'Unable to read device location.';
  }
}

interface MapCameraControllerProps {
  focusTarget: { lat: number; lng: number; zoom: number; nonce: number } | null;
  fitPoints: { lat: number; lng: number }[];
  fitNonce: number;
}

function MapCameraController({
  focusTarget,
  fitPoints,
  fitNonce,
}: MapCameraControllerProps) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const hasAutoFittedRef = useRef(false);

  useEffect(() => {
    if (!map || !focusTarget) return;
    if (!validateCoordinates(focusTarget.lat, focusTarget.lng)) return;
    map.panTo({ lat: focusTarget.lat, lng: focusTarget.lng });
    map.setZoom(focusTarget.zoom);
  }, [map, focusTarget]);

  useEffect(() => {
    if (!map || fitPoints.length === 0) return;
    const isManualFit = fitNonce > 0;
    if (!isManualFit && hasAutoFittedRef.current) return;

    if (fitPoints.length === 1) {
      hasAutoFittedRef.current = true;
      map.panTo(fitPoints[0]);
      map.setZoom(14);
      return;
    }

    if (!coreLib) return;
    hasAutoFittedRef.current = true;
    const bounds = new coreLib.LatLngBounds();
    for (const pt of fitPoints) {
      bounds.extend(pt);
    }
    map.fitBounds(bounds, 56);
  }, [map, coreLib, fitPoints, fitNonce]);

  return null;
}

interface BusAdvancedMarkerProps {
  location: BusLocationRecord;
  freshness: DisplayTrackingStatus;
  nowMs: number;
  selected: boolean;
  onSelect: () => void;
  onClose: () => void;
}

function BusAdvancedMarker({
  location,
  freshness,
  nowMs,
  selected,
  onSelect,
  onClose,
}: BusAdvancedMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const style = FRESHNESS_STYLES[freshness];
  const updatedMs = extractTimestampMs(location.updatedAt);
  const [renderedPos, setRenderedPos] = useState({ lat: location.lat, lng: location.lng });
  const prevPosRef = useRef({ lat: location.lat, lng: location.lng });

  useEffect(() => {
    const start = prevPosRef.current;
    const end = { lat: location.lat, lng: location.lng };
    if (start.lat === end.lat && start.lng === end.lng) return;

    const durationMs = 600;
    const startMs = performance.now();
    let rafId = 0;

    const step = (ts: number) => {
      const t = Math.min(1, (ts - startMs) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const lat = start.lat + (end.lat - start.lat) * eased;
      const lng = start.lng + (end.lng - start.lng) * eased;
      setRenderedPos({ lat, lng });
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevPosRef.current = end;
      }
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [location.lat, location.lng]);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={renderedPos}
        title={`${location.busNumber} (${style.text})`}
        onClick={onSelect}
        zIndex={freshness === 'LIVE' ? 30 : freshness === 'ACTIVE_BG' ? 20 : 10}
      >
        <Pin
          background={style.pinBg}
          borderColor={style.pinBorder}
          glyphColor={style.pinGlyph}
          scale={selected ? 1.25 : 1.05}
        >
          <span className="font-mono-tabular text-[10px] font-bold">
            {location.busNumber.replace(/[^0-9]/g, '').slice(-2) || 'B'}
          </span>
        </Pin>
      </AdvancedMarker>
      {selected && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={260}
          onCloseClick={onClose}
        >
          <div className="text-[#080B18] p-1 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-1">
              <strong className="font-semibold text-sm">{location.busNumber}</strong>
              <span
                className={`font-semibold uppercase tracking-wide ${
                  freshness === 'LIVE'
                    ? 'text-emerald-700'
                    : freshness === 'ACTIVE_BG'
                      ? 'text-amber-700'
                      : 'text-slate-500'
                }`}
              >
                {style.text}
              </span>
            </div>
            {location.routeName && (
              <p className="text-slate-700 font-medium">{location.routeName}</p>
            )}
            <p className="text-slate-600">Driver/Staff: {location.driverName}</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-[11px] font-mono">
              <span>Speed: {location.speedKmh.toFixed(1)} km/h</span>
              <span>Accuracy: ±{location.accuracyM} m</span>
              <span className="col-span-2 text-slate-500">
                Updated: {formatRelativeAge(updatedMs, nowMs)}
              </span>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

interface DriverLocationBroadcasterProps {
  account: UserAccount;
  userRole: UserRole;
  buses: BusRecord[];
  routes: RouteRecord[];
  assignedBusNumbers?: string[];
  fleetInDatabase?: boolean;
  broadcaster?: StaffLocationBroadcasterController;
  selectedBusId?: string;
  onSelectBusId?: (id: string) => void;
  sourceRole?: TelemetrySourceRole;
  onSourceRoleChange?: (role: TelemetrySourceRole) => void;
  onRefreshAll?: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function DriverLocationBroadcaster({
  account,
  userRole,
  buses,
  routes,
  assignedBusNumbers = [],
  fleetInDatabase = true,
  broadcaster: externalBroadcaster,
  selectedBusId: externalBusId,
  onSelectBusId,
  sourceRole: externalSourceRole,
  onSourceRoleChange,
  onRefreshAll,
  onNotify,
}: DriverLocationBroadcasterProps) {
  const [seedingFleet, setSeedingFleet] = useState(false);
  const [localSourceRole, setLocalSourceRole] = useState<TelemetrySourceRole>('driver');
  const sourceRole = externalSourceRole ?? localSourceRole;
  const setSourceRole = onSourceRoleChange ?? setLocalSourceRole;

  const eligibleBuses = useMemo(() => {
    if (userRole === 'ADMIN') return buses;
    const assignedSet: Record<string, boolean> = {};
    for (const num of assignedBusNumbers) {
      assignedSet[num.trim().toUpperCase()] = true;
    }
    return buses.filter((b) => assignedSet[b.busNumber.trim().toUpperCase()]);
  }, [assignedBusNumbers, buses, userRole]);

  const [localSelectedBusId, setLocalSelectedBusId] = useState('');
  const selectedBusId = externalBusId ?? localSelectedBusId;
  const setSelectedBusId = onSelectBusId ?? setLocalSelectedBusId;

  useEffect(() => {
    if (!selectedBusId && eligibleBuses.length > 0) {
      setSelectedBusId(eligibleBuses[0].id);
    } else if (selectedBusId && eligibleBuses.length > 0 && !eligibleBuses.some((b) => b.id === selectedBusId)) {
      setSelectedBusId(eligibleBuses[0].id);
    }
  }, [eligibleBuses, selectedBusId, setSelectedBusId]);

  const selectedBus = eligibleBuses.find((b) => b.id === selectedBusId) ?? null;
  const linkedRoute = useMemo(() => {
    if (!selectedBus) return undefined;
    return routes.find((r) => r.busId === selectedBus.id || r.busNumber === selectedBus.busNumber);
  }, [routes, selectedBus]);

  const fallbackBroadcaster = useStaffLocationBroadcaster({
    account: externalBroadcaster ? null : account,
    userRole,
    sourceRole,
    assignedBusNumbers,
    buses,
    routes,
    selectedBus,
    linkedRoute,
    fleetInDatabase,
    onNotify,
  });

  const activeBroadcaster = externalBroadcaster ?? fallbackBroadcaster;
  const {
    tripActive: isSharing,
    starting,
    stopping,
    resumedFromBackground,
    lastError,
    setLastError,
    writesSent,
    filteredCount,
    lastTelemetry,
    startTrip: handleStartSharing,
    stopTrip: handleStopSharing,
  } = activeBroadcaster;

  const handleInitializeFleet = useCallback(async () => {
    setSeedingFleet(true);
    setLastError('');
    try {
      await seedSampleFleetAndRoutes(account.uid, account.email);
      onNotify('success', 'Fleet buses and routes saved to database.');
      if (onRefreshAll) {
        await onRefreshAll();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to initialize fleet.';
      setLastError(msg);
      onNotify('error', msg);
    } finally {
      setSeedingFleet(false);
    }
  }, [account.email, account.uid, onNotify, onRefreshAll, setLastError]);

  if (!canRoleShareBusLocation(userRole)) {
    return (
      <div
        role="alert"
        className="bg-[#10162B] border border-[#EF4444]/40 rounded-xl p-6 space-y-2"
      >
        <div className="flex items-center gap-2 text-[#EF4444]">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <h2 className="font-display text-base font-semibold text-white">
            Location Sharing Restricted to Staff
          </h2>
        </div>
        <p className="text-sm text-[#AAB4CC]">
          Student accounts can track live bus locations in read-only mode only. Sign in with an administrator-authorized transportation staff account to share bus GPS.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#AAB4CC]/10 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Radio className={`w-4 h-4 ${isSharing ? 'text-[#22C55E]' : 'text-[#00E5FF]'}`} />
            <h2 className="font-display text-lg font-semibold text-white">
              Dual-Phone Mobile GPS Broadcaster
            </h2>
          </div>
          <p className="text-xs text-[#AAB4CC] max-w-2xl">
            Driver phone is primary; Conductor phone automatically takes over if the driver signal drops (&gt;30s) or loses accuracy. Noisy fixes (&gt;150m accuracy or &gt;140 km/h spikes) are filtered automatically.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span
            className={`font-mono-tabular text-xs font-semibold tracking-wider uppercase ${
              isSharing ? 'text-[#22C55E]' : starting ? 'text-[#F59E0B]' : 'text-[#AAB4CC]'
            }`}
          >
            {isSharing ? 'TRIP ACTIVE' : starting ? 'ACQUIRING GPS' : 'STANDBY'}
          </span>
          {lastTelemetry && (
            <span className="text-[10px] font-mono-tabular text-[#00E5FF]">
              {lastTelemetry.transport} · {sourceRole === 'driver' ? 'PRIMARY' : 'BACKUP'}
              {filteredCount > 0 ? ` · ${filteredCount} filtered` : ''}
            </span>
          )}
        </div>
      </div>

      {/* Source Role Selector (Driver Primary vs Conductor Fallback) */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[#AAB4CC] mr-1">This phone belongs to:</span>
        <button
          type="button"
          disabled={isSharing || starting}
          onClick={() => setSourceRole('driver')}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-60 ${
            sourceRole === 'driver'
              ? 'bg-[#00E5FF] text-[#080B18]'
              : 'bg-[#080B18] border border-[#AAB4CC]/20 text-[#AAB4CC] hover:text-white'
          }`}
        >
          Driver (Primary)
        </button>
        <button
          type="button"
          disabled={isSharing || starting}
          onClick={() => setSourceRole('conductor')}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-60 ${
            sourceRole === 'conductor'
              ? 'bg-[#00E5FF] text-[#080B18]'
              : 'bg-[#080B18] border border-[#AAB4CC]/20 text-[#AAB4CC] hover:text-white'
          }`}
        >
          Conductor (Backup)
        </button>
      </div>

      {!fleetInDatabase && (
        <div className="rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#FDE68A] space-y-1 max-w-xl">
            <p className="font-semibold text-sm text-[#FEF3C7]">
              Fleet buses are not saved in the database yet
            </p>
            <p className="text-[#FDE68A]/90">
              {userRole === 'ADMIN'
                ? 'Initialize the CampusRide fleet in Firestore once so drivers and conductors can broadcast live GPS locations.'
                : 'These buses are showing preview defaults. Ask an administrator to open Admin Portal and click "Initialize Fleet in Database" before sharing GPS.'}
            </p>
          </div>
          {userRole === 'ADMIN' && (
            <button
              type="button"
              disabled={seedingFleet}
              onClick={() => void handleInitializeFleet()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F59E0B] text-[#080B18] text-xs font-semibold hover:bg-[#FBBF24] disabled:opacity-60 whitespace-nowrap"
            >
              <Database className="w-4 h-4" />
              <span>{seedingFleet ? 'Initializing...' : 'Initialize Fleet in Database'}</span>
            </button>
          )}
        </div>
      )}

      {eligibleBuses.length === 0 ? (
        <div className="rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-4 text-sm text-[#FDE68A] space-y-1">
          <p className="font-medium">No buses assigned to your staff account yet.</p>
          <p className="text-xs text-[#FDE68A]/80">
            Ask a CampusRide administrator to add your bus number under <strong>Admin Portal → Settings &amp; Logs → Staff Access</strong>.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-6 space-y-1.5">
            <label htmlFor="broadcast-bus-select" className="block text-xs font-medium text-[#AAB4CC]">
              Select Bus to Broadcast
            </label>
            <select
              id="broadcast-bus-select"
              value={selectedBusId}
              disabled={isSharing || starting}
              onChange={(e) => setSelectedBusId(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-3 text-sm text-white focus:border-[#00E5FF] disabled:opacity-60"
            >
              {eligibleBuses.map((bus) => {
                const route = routes.find((r) => r.busId === bus.id || r.busNumber === bus.busNumber);
                return (
                  <option key={bus.id} value={bus.id}>
                    {bus.busNumber} · {bus.registrationNumber}{route ? ` — ${route.routeName}` : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="md:col-span-6">
            {isSharing || starting ? (
              <button
                type="button"
                disabled={stopping}
                onClick={() => void handleStopSharing()}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#EF4444] text-white text-sm font-semibold hover:bg-[#DC2626] disabled:opacity-60 transition-colors"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>{stopping ? 'Stopping...' : 'Stop Sharing Location'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStartSharing()}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#00E5FF] text-[#080B18] text-sm font-semibold hover:bg-[#38EDFF] transition-colors"
              >
                <Navigation className="w-4 h-4" />
                <span>Start Sharing Live Location</span>
              </button>
            )}
          </div>
        </div>
      )}

      {resumedFromBackground && isSharing && (
        <div className="rounded-lg border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-4 py-2.5 text-xs text-[#BAE6FD]">
          Active trip restored automatically from your previous session. Tap <strong>Stop Sharing Location</strong> when you are done to set the bus offline.
        </div>
      )}

      <p className="text-[11px] text-[#AAB4CC] leading-relaxed">
        Background tracking: Switching tabs inside CampusRide keeps live GPS running continuously. Your bus remains marked <strong>Active</strong> on the website until you return and tap <strong>Stop Sharing / Turn Off</strong>, and GPS automatically resumes when you reopen CampusRide. Note: mobile browsers pause new hardware GPS fixes if the tab is completely closed—minimize your browser or add CampusRide to your home screen for uninterrupted updates.
      </p>

      {lastError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3.5 text-xs text-[#FCA5A5]"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
          <span>{lastError}</span>
        </div>
      )}

      {lastTelemetry && (
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#AAB4CC]/10 text-xs">
          <div className="bg-[#080B18] border border-[#AAB4CC]/10 rounded-lg p-3">
            <dt className="text-[#AAB4CC]">Coordinates</dt>
            <dd className="font-mono-tabular text-white mt-1 text-[11px] break-all">
              {lastTelemetry.lat.toFixed(5)}, {lastTelemetry.lng.toFixed(5)}
            </dd>
          </div>
          <div className="bg-[#080B18] border border-[#AAB4CC]/10 rounded-lg p-3">
            <dt className="text-[#AAB4CC]">Speed</dt>
            <dd className="font-mono-tabular text-[#00E5FF] text-sm font-semibold mt-1">
              {lastTelemetry.speedKmh.toFixed(1)} km/h
            </dd>
          </div>
          <div className="bg-[#080B18] border border-[#AAB4CC]/10 rounded-lg p-3">
            <dt className="text-[#AAB4CC]">GPS Accuracy</dt>
            <dd className="font-mono-tabular text-white text-sm font-semibold mt-1">
              ±{lastTelemetry.accuracyM} m
            </dd>
          </div>
          <div className="bg-[#080B18] border border-[#AAB4CC]/10 rounded-lg p-3">
            <dt className="text-[#AAB4CC]">Updates Sent</dt>
            <dd className="font-mono-tabular text-[#22C55E] text-sm font-semibold mt-1">
              {writesSent}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}

interface LiveBusTrackingViewProps {
  mode: 'STUDENT' | 'ADMIN' | 'STAFF';
  account: UserAccount;
  userRole: UserRole;
  buses: BusRecord[];
  routes: RouteRecord[];
  studentPasses?: BusPassRecord[];
  staffRecord?: StaffMember | null;
  fleetInDatabase?: boolean;
  broadcaster?: StaffLocationBroadcasterController;
  selectedBusId?: string;
  onSelectBusId?: (id: string) => void;
  sourceRole?: TelemetrySourceRole;
  onSourceRoleChange?: (role: TelemetrySourceRole) => void;
  onRefreshAll?: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function LiveBusTrackingView({
  mode,
  account,
  userRole,
  buses,
  routes,
  studentPasses = [],
  staffRecord = null,
  fleetInDatabase = true,
  broadcaster,
  selectedBusId,
  onSelectBusId,
  sourceRole,
  onSourceRoleChange,
  onRefreshAll,
  onNotify,
}: LiveBusTrackingViewProps) {
  const canBroadcast = canRoleShareBusLocation(userRole);
  const [subTab, setSubTab] = useState<'map' | 'broadcast'>(
    mode === 'STAFF' && canBroadcast ? 'broadcast' : 'map',
  );
  const [locations, setLocations] = useState<BusLocationRecord[]>([]);
  const [rtdbSources, setRtdbSources] = useState<
    Record<string, { driver?: LiveSourcePing; conductor?: LiveSourcePing }>
  >({});
  const [subscriptionError, setSubscriptionError] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const activePassBusNumber = useMemo(() => {
    const active = studentPasses.find((p) => p.status === 'ACTIVE');
    return active?.busNumber ?? '';
  }, [studentPasses]);

  const [selectedBusFilter, setSelectedBusFilter] = useState<string>(
    mode === 'STUDENT' && activePassBusNumber ? activePassBusNumber : 'ALL',
  );
  const [selectedMarkerBusId, setSelectedMarkerBusId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    zoom: number;
    nonce: number;
  } | null>(null);
  const [fitNonce, setFitNonce] = useState(0);
  const [viewerLocation, setViewerLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locatingViewer, setLocatingViewer] = useState(false);

  useEffect(() => {
    const unsubFirestore = subscribeToBusLocations(
      (records) => {
        setLocations(records);
        setSubscriptionError('');
      },
      (err) => {
        console.error('Live tracking subscription error:', err);
        setSubscriptionError('Unable to load live bus locations right now.');
      },
    );
    const unsubRtdb = subscribeToDualSourcePings((sources) => {
      setRtdbSources(sources);
    });
    return () => {
      unsubFirestore();
      if (unsubRtdb) unsubRtdb();
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 10_000);
    return () => window.clearInterval(timer);
  }, []);

  // Merge dual-phone RTDB arbitrated pings over Firestore fallback pings
  const effectiveLocations = useMemo(() => {
    const byBusId: Record<string, BusLocationRecord> = {};
    for (const loc of locations) {
      byBusId[loc.busId] = loc;
    }
    for (const [busId, src] of Object.entries(rtdbSources)) {
      const arbitrated = pickActiveBusPing(busId, src.driver, src.conductor, nowMs);
      if (arbitrated.active) {
        const p = arbitrated.active;
        byBusId[busId] = {
          busId: p.busId,
          busNumber: p.busNumber,
          routeId: p.routeId,
          routeName: p.routeName,
          driverUid: p.uid,
          driverName: `${p.displayName} · ${arbitrated.sourceLabel}${arbitrated.stale ? ` (Signal lost ${arbitrated.signalAgeSec}s ago)` : ''}`,
          lat: p.lat,
          lng: p.lng,
          accuracyM: p.accuracyMeters,
          speedKmh: p.speedKmh,
          headingDeg: p.headingDeg,
          isSharing: p.tripActive,
          startedAt: new Date(p.updatedAtMs).toISOString(),
          updatedAt: p.updatedAtMs,
        };
      }
    }
    return Object.values(byBusId);
  }, [locations, nowMs, rtdbSources]);

  // Index latest arbitrated locations by busId (using plain Record to avoid shadowing global Map)
  const locationByBusId = useMemo(() => {
    const map: Record<string, BusLocationRecord> = {};
    for (const loc of effectiveLocations) {
      map[loc.busId] = loc;
    }
    return map;
  }, [effectiveLocations]);

  const fleetRows = useMemo(() => {
    return buses.map((bus) => {
      const route = routes.find((r) => r.busId === bus.id || r.busNumber === bus.busNumber);
      const loc = locationByBusId[bus.id] ?? null;
      const updatedMs = loc ? extractTimestampMs(loc.updatedAt) : null;
      const freshness: DisplayTrackingStatus = loc
        ? getDisplayTrackingStatus(updatedMs, loc.isSharing, nowMs)
        : 'OFFLINE';
      return { bus, route, loc, updatedMs, freshness };
    });
  }, [buses, locationByBusId, nowMs, routes]);

  const filteredRows = useMemo(() => {
    if (selectedBusFilter === 'ALL') return fleetRows;
    return fleetRows.filter((row) => row.bus.busNumber === selectedBusFilter);
  }, [fleetRows, selectedBusFilter]);

  const visibleMarkers = useMemo(() => {
    return filteredRows.filter(
      (row): row is typeof row & { loc: BusLocationRecord } =>
        row.loc !== null && validateCoordinates(row.loc.lat, row.loc.lng),
    );
  }, [filteredRows]);

  const fitPoints = useMemo(() => {
    const activePts = visibleMarkers
      .filter((r) => r.freshness === 'LIVE' || r.freshness === 'ACTIVE_BG')
      .map((r) => ({ lat: r.loc.lat, lng: r.loc.lng }));
    if (activePts.length > 0) return activePts;
    return visibleMarkers.map((r) => ({ lat: r.loc.lat, lng: r.loc.lng }));
  }, [visibleMarkers]);

  const liveCount = fleetRows.filter((r) => r.freshness === 'LIVE').length;
  const activeBgCount = fleetRows.filter((r) => r.freshness === 'ACTIVE_BG').length;

  function handleLocateMe() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onNotify('error', 'Geolocation is not supported by this browser.');
      return;
    }
    setLocatingViewer(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (validateCoordinates(latitude, longitude)) {
          setViewerLocation({ lat: latitude, lng: longitude });
          setFocusTarget({
            lat: latitude,
            lng: longitude,
            zoom: 14,
            nonce: Date.now(),
          });
        }
        setLocatingViewer(false);
      },
      (err) => {
        setLocatingViewer(false);
        onNotify('error', getGeolocationErrorMessage(err));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 },
    );
  }

  function handleFocusBus(row: (typeof fleetRows)[number]) {
    if (!row.loc || !validateCoordinates(row.loc.lat, row.loc.lng)) {
      onNotify('info', `No GPS signal received for ${row.bus.busNumber} yet.`);
      return;
    }
    setSelectedMarkerBusId(row.bus.id);
    setFocusTarget({
      lat: row.loc.lat,
      lng: row.loc.lng,
      zoom: 15,
      nonce: Date.now(),
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#AAB4CC]/15 pb-5">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {mode === 'ADMIN'
              ? 'Live Fleet Tracking'
              : mode === 'STAFF'
                ? 'Share Bus GPS & Fleet Map'
                : 'Live Bus Tracking'}
          </h1>
          <p className="text-sm text-[#AAB4CC]">
            {canBroadcast
              ? 'Real-time locations shared directly from driver and conductor mobile devices.'
              : 'Read-only live tracking. Only authorized transportation staff accounts can broadcast bus GPS.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tabular">
          <span className="text-[#22C55E] font-semibold">Live: {liveCount}</span>
          <span className="text-[#F59E0B] font-semibold">Active (BG): {activeBgCount}</span>
          <span className="text-[#AAB4CC]">Total Fleet: {fleetRows.length}</span>
        </div>
      </div>

      {canBroadcast && (
        <div className="flex items-center gap-2 border-b border-[#AAB4CC]/15 pb-3">
          <button
            type="button"
            onClick={() => setSubTab('map')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
              subTab === 'map'
                ? 'bg-[#00E5FF] text-[#080B18]'
                : 'bg-[#10162B] text-[#AAB4CC] border border-[#AAB4CC]/15 hover:text-white'
            }`}
          >
            Live Fleet Map
          </button>
          <button
            type="button"
            onClick={() => setSubTab('broadcast')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
              subTab === 'broadcast'
                ? 'bg-[#00E5FF] text-[#080B18]'
                : 'bg-[#10162B] text-[#AAB4CC] border border-[#AAB4CC]/15 hover:text-white'
            }`}
          >
            Broadcast Mobile GPS
          </button>
        </div>
      )}

      {canBroadcast && subTab === 'broadcast' && (
        <DriverLocationBroadcaster
          account={account}
          userRole={userRole}
          buses={buses}
          routes={routes}
          assignedBusNumbers={staffRecord?.assignedBusNumbers ?? []}
          fleetInDatabase={fleetInDatabase}
          broadcaster={broadcaster}
          selectedBusId={selectedBusId}
          onSelectBusId={onSelectBusId}
          sourceRole={sourceRole}
          onSourceRoleChange={onSourceRoleChange}
          onRefreshAll={onRefreshAll}
          onNotify={onNotify}
        />
      )}

      {subTab === 'map' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-4">
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="bus-track-filter" className="text-xs font-medium text-[#AAB4CC]">
                Filter Bus
              </label>
              <select
                id="bus-track-filter"
                value={selectedBusFilter}
                onChange={(e) => {
                  setSelectedBusFilter(e.target.value);
                  setSelectedMarkerBusId(null);
                  setFitNonce((n) => n + 1);
                }}
                className="rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-xs text-white focus:border-[#00E5FF]"
              >
                <option value="ALL">All Buses ({fleetRows.length})</option>
                {fleetRows.map((row) => (
                  <option key={row.bus.id} value={row.bus.busNumber}>
                    {row.bus.busNumber} · {row.freshness}
                    {activePassBusNumber && row.bus.busNumber === activePassBusNumber ? ' (My Pass)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {fitPoints.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFitNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#AAB4CC]/20 text-xs font-medium text-white hover:border-[#00E5FF] transition-colors"
                >
                  <Bus className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>Fit Buses</span>
                </button>
              )}
              <button
                type="button"
                disabled={locatingViewer}
                onClick={handleLocateMe}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#AAB4CC]/20 text-xs font-medium text-white hover:border-[#00E5FF] disabled:opacity-60 transition-colors"
              >
                <LocateFixed className="w-3.5 h-3.5 text-[#00E5FF]" />
                <span>{locatingViewer ? 'Locating...' : 'My Location'}</span>
              </button>
            </div>
          </div>

          {subscriptionError && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]"
            >
              {subscriptionError}
            </div>
          )}

          {/* Map Viewport (explicit height prevents CF2 0x0 collapse) */}
          <div className="rounded-xl overflow-hidden border border-[#AAB4CC]/15 bg-[#10162B] relative">
            <div className="w-full h-[420px] sm:h-[500px] relative">
              {!MAPS_API_KEY ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <Crosshair className="w-8 h-8 text-[#00E5FF]" />
                  <p className="font-display text-base font-semibold text-white">
                    Google Maps API Key Not Configured
                  </p>
                  <p className="text-xs text-[#AAB4CC] max-w-md">
                    Live GPS coordinates are still syncing in the table below. Add <code className="font-mono-tabular text-[#00E5FF]">VITE_GOOGLE_MAPS_API_KEY</code> to enable the interactive map view.
                  </p>
                </div>
              ) : (
                <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']}>
                  <Map
                    mapId="DEMO_MAP_ID"
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    defaultCenter={REGIONAL_FALLBACK_CENTER}
                    defaultZoom={REGIONAL_FALLBACK_ZOOM}
                    gestureHandling="greedy"
                    mapTypeControl={false}
                    streetViewControl={false}
                    fullscreenControl
                    className="w-full h-full"
                  >
                    <MapCameraController
                      focusTarget={focusTarget}
                      fitPoints={fitPoints}
                      fitNonce={fitNonce}
                    />
                    {visibleMarkers.map((row) => (
                      <BusAdvancedMarker
                        key={row.bus.id}
                        location={row.loc}
                        freshness={row.freshness}
                        nowMs={nowMs}
                        selected={selectedMarkerBusId === row.bus.id}
                        onSelect={() => setSelectedMarkerBusId(row.bus.id)}
                        onClose={() => setSelectedMarkerBusId(null)}
                      />
                    ))}
                    {viewerLocation && (
                      <AdvancedMarker position={viewerLocation} title="Your Location">
                        <div className="w-3.5 h-3.5 rounded-full bg-blue-500 border-2 border-white shadow-md" />
                      </AdvancedMarker>
                    )}
                  </Map>
                </APIProvider>
              )}

              {visibleMarkers.length === 0 && MAPS_API_KEY && (
                <div className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-center">
                  <div className="bg-[#080B18]/92 border border-[#AAB4CC]/25 rounded-lg px-4 py-2.5 text-xs text-[#AAB4CC] max-w-md text-center shadow-lg">
                    No buses have shared a live GPS fix yet. Markers appear automatically as soon as a driver or conductor starts sharing.
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-[#AAB4CC]/15 bg-[#080B18]/80 text-[11px] text-[#AAB4CC]">
              <span>
                Live markers refresh automatically via Firestore. Click any bus marker or table row for details.
              </span>
              <a
                href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-white"
              >
                Google Maps Terms
              </a>
            </div>
          </div>

          {/* Fleet GPS Status Table */}
          <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#AAB4CC]/10 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                Fleet GPS Status
              </h2>
              <span className="text-xs text-[#AAB4CC] font-mono-tabular">
                {filteredRows.length} {filteredRows.length === 1 ? 'bus' : 'buses'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
                  <tr>
                    <th className="py-3 px-5 font-medium">Bus</th>
                    <th className="py-3 px-4 font-medium">Route</th>
                    <th className="py-3 px-4 font-medium">Driver / Staff</th>
                    <th className="py-3 px-4 font-medium">Signal</th>
                    <th className="py-3 px-4 font-medium text-right">Speed</th>
                    <th className="py-3 px-4 font-medium text-right">Accuracy</th>
                    {viewerLocation && (
                      <th className="py-3 px-4 font-medium text-right">Distance</th>
                    )}
                    <th className="py-3 px-5 font-medium text-right">Last Update</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#AAB4CC]/10">
                  {filteredRows.map((row) => {
                    const style = FRESHNESS_STYLES[row.freshness];
                    const hasCoords = Boolean(row.loc && validateCoordinates(row.loc.lat, row.loc.lng));
                    const distanceKm =
                      viewerLocation && row.loc && hasCoords
                        ? haversineDistanceKm(viewerLocation.lat, viewerLocation.lng, row.loc.lat, row.loc.lng)
                        : null;
                    return (
                      <tr
                        key={row.bus.id}
                        onClick={() => handleFocusBus(row)}
                        className={`transition-colors ${
                          hasCoords ? 'cursor-pointer hover:bg-[#151D35]' : 'opacity-75'
                        } ${selectedMarkerBusId === row.bus.id ? 'bg-[#151D35]' : ''}`}
                      >
                        <td className="py-3 px-5 font-mono-tabular text-[#00E5FF] font-medium whitespace-nowrap">
                          {row.bus.busNumber}
                        </td>
                        <td className="py-3 px-4 text-white">
                          {row.route?.routeName ?? row.loc?.routeName ?? 'Unassigned'}
                        </td>
                        <td className="py-3 px-4 text-[#AAB4CC]">
                          {row.loc?.driverName || row.bus.driverName}
                        </td>
                        <td className={`py-3 px-4 font-mono-tabular text-xs font-semibold ${style.colorClass}`}>
                          {style.text}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-right text-white">
                          {row.loc ? `${row.loc.speedKmh.toFixed(1)} km/h` : '—'}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-right text-[#AAB4CC]">
                          {row.loc ? `±${row.loc.accuracyM} m` : '—'}
                        </td>
                        {viewerLocation && (
                          <td className="py-3 px-4 font-mono-tabular text-right text-[#00E5FF]">
                            {distanceKm !== null ? formatDistanceKm(distanceKm) : '—'}
                          </td>
                        )}
                        <td className="py-3 px-5 font-mono-tabular text-right text-xs text-[#AAB4CC] whitespace-nowrap">
                          {formatRelativeAge(row.updatedMs, nowMs)}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredRows.length === 0 && (
                    <tr>
                      <td colSpan={viewerLocation ? 8 : 7} className="py-8 px-5 text-center text-sm text-[#AAB4CC]">
                        No fleet buses match the selected filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
