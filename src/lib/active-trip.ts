import { TRACKING_CONSTANTS, validateCoordinates } from './cbpms-logic';
import type { UserRole } from '../types/cbpms';
import type { TelemetrySourceRole } from '../types/production';

export const ACTIVE_TRIP_STORAGE_KEY = 'campusride_active_trip_v1';

export type DisplayTrackingStatus = 'LIVE' | 'ACTIVE_BG' | 'OFFLINE';

export interface PersistedActiveTrip {
  uid: string;
  busId: string;
  busNumber: string;
  routeId: string;
  routeName: string;
  sourceRole: TelemetrySourceRole;
  startedAt: string;
  lastLat: number | null;
  lastLng: number | null;
  lastAccuracyM: number;
  lastSpeedKmh: number;
  lastHeadingDeg: number;
  lastUpdatedAtMs: number | null;
}

export function serializeActiveTrip(trip: PersistedActiveTrip): string {
  return JSON.stringify(trip);
}

export function parseActiveTrip(raw: string | null | undefined): PersistedActiveTrip | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedActiveTrip>;
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      !parsed.uid.trim() ||
      typeof parsed.busId !== 'string' ||
      !parsed.busId.trim() ||
      typeof parsed.busNumber !== 'string' ||
      !parsed.busNumber.trim() ||
      (parsed.sourceRole !== 'driver' && parsed.sourceRole !== 'conductor') ||
      typeof parsed.startedAt !== 'string' ||
      !parsed.startedAt.trim()
    ) {
      return null;
    }

    const hasValidCoords =
      typeof parsed.lastLat === 'number' &&
      typeof parsed.lastLng === 'number' &&
      validateCoordinates(parsed.lastLat, parsed.lastLng);

    return {
      uid: parsed.uid,
      busId: parsed.busId,
      busNumber: parsed.busNumber.trim().toUpperCase(),
      routeId: typeof parsed.routeId === 'string' ? parsed.routeId : '',
      routeName: typeof parsed.routeName === 'string' ? parsed.routeName : '',
      sourceRole: parsed.sourceRole,
      startedAt: parsed.startedAt,
      lastLat: hasValidCoords ? parsed.lastLat! : null,
      lastLng: hasValidCoords ? parsed.lastLng! : null,
      lastAccuracyM:
        typeof parsed.lastAccuracyM === 'number' && Number.isFinite(parsed.lastAccuracyM)
          ? Math.max(0, Math.round(parsed.lastAccuracyM))
          : 0,
      lastSpeedKmh:
        typeof parsed.lastSpeedKmh === 'number' && Number.isFinite(parsed.lastSpeedKmh)
          ? Math.max(0, parsed.lastSpeedKmh)
          : 0,
      lastHeadingDeg:
        typeof parsed.lastHeadingDeg === 'number' && Number.isFinite(parsed.lastHeadingDeg)
          ? parsed.lastHeadingDeg
          : -1,
      lastUpdatedAtMs:
        typeof parsed.lastUpdatedAtMs === 'number' && Number.isFinite(parsed.lastUpdatedAtMs)
          ? parsed.lastUpdatedAtMs
          : null,
    };
  } catch {
    return null;
  }
}

export function shouldAutoResumeTrip(
  trip: PersistedActiveTrip | null,
  currentUid: string | null | undefined,
  userRole: UserRole,
  assignedBusNumbers: string[],
): boolean {
  if (!trip || !currentUid) return false;
  if (trip.uid !== currentUid) return false;
  if (userRole === 'ADMIN') return true;
  if (userRole !== 'STAFF') return false;
  const target = trip.busNumber.trim().toUpperCase();
  return assignedBusNumbers.some((n) => n.trim().toUpperCase() === target);
}

/**
 * UI display status for the live bus map and fleet table:
 * - LIVE: tracking is ON and a GPS ping arrived within the live threshold (2m)
 * - ACTIVE_BG: tracking is ON (driver/conductor hasn't turned it off), even if the tab
 *   was closed, screen locked, or signal is momentarily delayed (>2m ago)
 * - OFFLINE: tracking was explicitly turned OFF (isSharing === false) or never started
 */
export function getDisplayTrackingStatus(
  updatedAtMs: number | null,
  isSharing: boolean,
  nowMs: number = Date.now(),
): DisplayTrackingStatus {
  if (!isSharing || updatedAtMs === null || !Number.isFinite(updatedAtMs)) {
    return 'OFFLINE';
  }
  const ageMs = Math.max(0, nowMs - updatedAtMs);
  if (ageMs <= TRACKING_CONSTANTS.liveThresholdMs) {
    return 'LIVE';
  }
  return 'ACTIVE_BG';
}

export function saveActiveTripToStorage(trip: PersistedActiveTrip): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_TRIP_STORAGE_KEY, serializeActiveTrip(trip));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function loadActiveTripFromStorage(): PersistedActiveTrip | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseActiveTrip(window.localStorage.getItem(ACTIVE_TRIP_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function clearActiveTripFromStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACTIVE_TRIP_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
