import { haversineDistanceKm, validateCoordinates } from './cbpms-logic';
import type {
  ArbitratedBusPing,
  BoardingScanRecord,
  ComplianceItemStatus,
  ComplianceState,
  FleetComplianceRecord,
  LiveSourcePing,
  RosterStudentRecord,
  RotatingQrPayload,
} from '../types/production';

export const TELEMETRY_CONSTANTS = {
  STALE_AFTER_MS: 30_000,
  MIN_WRITE_INTERVAL_MS: 5_000,
  MAX_ACCEPTABLE_ACCURACY_M: 150,
  MAX_REALISTIC_SPEED_KMH: 140,
  DRIVER_DEGRADED_ACCURACY_M: 80,
  CONDUCTOR_GOOD_ACCURACY_M: 40,
  CONDUCTOR_ACCURACY_ADVANTAGE_RATIO: 2.5,
  DUPLICATE_SCAN_WINDOW_MS: 30 * 60 * 1000,
  QR_DEFAULT_TTL_SEC: 45,
} as const;

/**
 * Arbitrates between Driver (primary) and Conductor (fallback) live GPS pings.
 * Promotes Conductor automatically if Driver is inactive/stale (> 30s) or degraded while
 * Conductor has dramatically better accuracy.
 */
export function pickActiveBusPing(
  busId: string,
  driverPing: LiveSourcePing | null | undefined,
  conductorPing: LiveSourcePing | null | undefined,
  nowMs: number,
): ArbitratedBusPing {
  const isValidLive = (p: LiveSourcePing | null | undefined): p is LiveSourcePing =>
    Boolean(
      p &&
        p.tripActive &&
        validateCoordinates(p.lat, p.lng) &&
        Number.isFinite(p.updatedAtMs) &&
        p.updatedAtMs > 0,
    );

  const driverOk = isValidLive(driverPing);
  const conductorOk = isValidLive(conductorPing);

  const driverAgeMs = driverOk ? Math.max(0, nowMs - driverPing.updatedAtMs) : Number.POSITIVE_INFINITY;
  const conductorAgeMs = conductorOk ? Math.max(0, nowMs - conductorPing.updatedAtMs) : Number.POSITIVE_INFINITY;

  const driverFresh = driverOk && driverAgeMs <= TELEMETRY_CONSTANTS.STALE_AFTER_MS;
  const conductorFresh = conductorOk && conductorAgeMs <= TELEMETRY_CONSTANTS.STALE_AFTER_MS;

  if (driverFresh && conductorFresh) {
    const driverDegraded = driverPing.accuracyMeters > TELEMETRY_CONSTANTS.DRIVER_DEGRADED_ACCURACY_M;
    const conductorSharp = conductorPing.accuracyMeters <= TELEMETRY_CONSTANTS.CONDUCTOR_GOOD_ACCURACY_M;
    const muchBetter =
      driverPing.accuracyMeters >=
      conductorPing.accuracyMeters * TELEMETRY_CONSTANTS.CONDUCTOR_ACCURACY_ADVANTAGE_RATIO;

    if (driverDegraded && conductorSharp && muchBetter) {
      return {
        busId,
        active: conductorPing,
        sourceLabel: 'GPS: Conductor (Backup)',
        promotedReason: 'Promoted for higher GPS accuracy while driver fix is degraded',
        signalAgeSec: Math.round(conductorAgeMs / 1000),
        stale: false,
      };
    }

    return {
      busId,
      active: driverPing,
      sourceLabel: 'GPS: Driver',
      promotedReason: 'Primary driver device active',
      signalAgeSec: Math.round(driverAgeMs / 1000),
      stale: false,
    };
  }

  if (driverFresh) {
    return {
      busId,
      active: driverPing,
      sourceLabel: 'GPS: Driver',
      promotedReason: 'Primary driver device active',
      signalAgeSec: Math.round(driverAgeMs / 1000),
      stale: false,
    };
  }

  if (conductorFresh) {
    return {
      busId,
      active: conductorPing,
      sourceLabel: 'GPS: Conductor (Backup)',
      promotedReason: driverOk
        ? `Driver signal stale (${Math.round(driverAgeMs / 1000)}s ago)`
        : 'Driver trip inactive; conductor backup promoted',
      signalAgeSec: Math.round(conductorAgeMs / 1000),
      stale: false,
    };
  }

  // Neither is fresh: surface the most recent valid ping marked stale, or offline.
  if (driverOk || conductorOk) {
    const newest = driverAgeMs <= conductorAgeMs ? driverPing! : conductorPing!;
    const ageMs = Math.min(driverAgeMs, conductorAgeMs);
    return {
      busId,
      active: newest,
      sourceLabel: newest.sourceRole === 'driver' ? 'GPS: Driver' : 'GPS: Conductor (Backup)',
      promotedReason: 'Signal stale across assigned devices',
      signalAgeSec: Math.round(ageMs / 1000),
      stale: true,
    };
  }

  return {
    busId,
    active: null,
    sourceLabel: 'OFFLINE',
    promotedReason: 'No active GPS source',
    signalAgeSec: -1,
    stale: true,
  };
}

export interface TelemetryFilterResult {
  accept: boolean;
  reason?: 'INVALID_COORDS' | 'LOW_ACCURACY' | 'THROTTLED' | 'SPEED_SPIKE';
  computedSpeedKmh: number;
}

/**
 * Filters noisy GPS updates: rejects invalid coordinates, accuracy > 150m (unless no recent fix),
 * write intervals < 5s, and impossible speed spikes > 140 km/h.
 */
export function evaluateTelemetryFix(
  prevFix: { lat: number; lng: number; updatedAtMs: number } | null,
  nextFix: { lat: number; lng: number; accuracyMeters: number; reportedSpeedKmh?: number; nowMs: number },
): TelemetryFilterResult {
  if (!validateCoordinates(nextFix.lat, nextFix.lng)) {
    return { accept: false, reason: 'INVALID_COORDS', computedSpeedKmh: 0 };
  }

  const hasRecentFix =
    prevFix !== null && nextFix.nowMs - prevFix.updatedAtMs <= TELEMETRY_CONSTANTS.STALE_AFTER_MS * 2;

  if (
    hasRecentFix &&
    Number.isFinite(nextFix.accuracyMeters) &&
    nextFix.accuracyMeters > TELEMETRY_CONSTANTS.MAX_ACCEPTABLE_ACCURACY_M
  ) {
    return { accept: false, reason: 'LOW_ACCURACY', computedSpeedKmh: 0 };
  }

  if (prevFix !== null) {
    const elapsedMs = nextFix.nowMs - prevFix.updatedAtMs;
    if (elapsedMs < TELEMETRY_CONSTANTS.MIN_WRITE_INTERVAL_MS) {
      return { accept: false, reason: 'THROTTLED', computedSpeedKmh: 0 };
    }
    const distKm = haversineDistanceKm(prevFix.lat, prevFix.lng, nextFix.lat, nextFix.lng);
    const impliedSpeedKmh = elapsedMs > 0 ? distKm / (elapsedMs / 3_600_000) : 0;
    const speedKmh =
      typeof nextFix.reportedSpeedKmh === 'number' && Number.isFinite(nextFix.reportedSpeedKmh) && nextFix.reportedSpeedKmh >= 0
        ? Math.max(nextFix.reportedSpeedKmh, impliedSpeedKmh)
        : impliedSpeedKmh;

    if (impliedSpeedKmh > TELEMETRY_CONSTANTS.MAX_REALISTIC_SPEED_KMH && distKm > 0.2) {
      return { accept: false, reason: 'SPEED_SPIKE', computedSpeedKmh: Math.round(impliedSpeedKmh) };
    }

    return { accept: true, computedSpeedKmh: Math.min(TELEMETRY_CONSTANTS.MAX_REALISTIC_SPEED_KMH, Math.round(speedKmh * 10) / 10) };
  }

  const reported =
    typeof nextFix.reportedSpeedKmh === 'number' && Number.isFinite(nextFix.reportedSpeedKmh) && nextFix.reportedSpeedKmh >= 0
      ? nextFix.reportedSpeedKmh
      : 0;
  return { accept: true, computedSpeedKmh: Math.min(TELEMETRY_CONSTANTS.MAX_REALISTIC_SPEED_KMH, Math.round(reported * 10) / 10) };
}

export function estimateStopEtaMinutes(distanceKm: number, speedKmh: number): number | null {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return null;
  // Blend with realistic campus shuttle city speed (22 km/h) when stopped at a traffic light.
  const effectiveSpeed = Number.isFinite(speedKmh) && speedKmh >= 8 ? Math.min(speedKmh, 65) : 22;
  return Math.max(1, Math.round((distanceKm / effectiveSpeed) * 60));
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64u: string): string {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64u.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Computes a short-lived rotating QR token payload structure.
 * Note: Production anti-fraud signing MUST run server-side inside Cloud Functions using a secret HMAC key.
 */
export function buildRotatingQrPayload(
  input: {
    passId: string;
    passNumber: string;
    routeId: string;
    busId: string;
    busNumber: string;
    studentPhotoUrl?: string;
  },
  nowMs: number,
  ttlSec: number = TELEMETRY_CONSTANTS.QR_DEFAULT_TTL_SEC,
): RotatingQrPayload {
  const safeTtl = Math.min(60, Math.max(30, Math.round(ttlSec)));
  const iat = Math.floor(nowMs / 1000);
  return {
    v: 1,
    passId: input.passId,
    passNumber: input.passNumber,
    routeId: input.routeId,
    busId: input.busId,
    busNumber: input.busNumber,
    studentPhotoUrl: input.studentPhotoUrl || '',
    iat,
    exp: iat + safeTtl,
  };
}

export async function signHmacSha256Base64Url(message: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBuf = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(message));
  const bytes = new Uint8Array(sigBuf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function createSignedRotatingQrToken(
  payload: RotatingQrPayload,
  secret: string,
): Promise<string> {
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const sig = await signHmacSha256Base64Url(`cr1.${encodedPayload}`, secret);
  return `cr1.${encodedPayload}.${sig}`;
}

export async function verifySignedRotatingQrToken(
  token: string,
  secret: string,
  nowMs: number,
): Promise<{ valid: boolean; reason?: 'MALFORMED' | 'BAD_SIGNATURE' | 'EXPIRED'; payload?: RotatingQrPayload }> {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'cr1') {
    return { valid: false, reason: 'MALFORMED' };
  }
  const expectedSig = await signHmacSha256Base64Url(`cr1.${parts[1]}`, secret);
  if (!timingSafeEqualString(parts[2], expectedSig)) {
    return { valid: false, reason: 'BAD_SIGNATURE' };
  }
  try {
    const parsed = JSON.parse(fromBase64Url(parts[1])) as RotatingQrPayload;
    if (!parsed || parsed.v !== 1 || !parsed.passId || typeof parsed.exp !== 'number') {
      return { valid: false, reason: 'MALFORMED' };
    }
    if (Math.floor(nowMs / 1000) > parsed.exp) {
      return { valid: false, reason: 'EXPIRED', payload: parsed };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: 'MALFORMED' };
  }
}

export function detectDuplicateCrossBusScan(
  recentScans: Pick<BoardingScanRecord, 'passNumber' | 'busNumber' | 'scannedAtMs' | 'result'>[],
  passNumber: string,
  currentBusNumber: string,
  nowMs: number,
  windowMs: number = TELEMETRY_CONSTANTS.DUPLICATE_SCAN_WINDOW_MS,
): { duplicate: boolean; previousBusNumber?: string; minutesAgo?: number } {
  const normPass = passNumber.trim().toUpperCase();
  const normBus = currentBusNumber.trim().toUpperCase();
  for (const scan of recentScans) {
    if (scan.result !== 'ALLOWED') continue;
    if (scan.passNumber.trim().toUpperCase() !== normPass) continue;
    const elapsed = nowMs - scan.scannedAtMs;
    if (elapsed >= 0 && elapsed <= windowMs) {
      if (scan.busNumber.trim().toUpperCase() !== normBus) {
        return {
          duplicate: true,
          previousBusNumber: scan.busNumber,
          minutesAgo: Math.max(0, Math.round(elapsed / 60_000)),
        };
      }
    }
  }
  return { duplicate: false };
}

export function calculateProRatedTransfer(input: {
  currentFeeInr: number;
  totalDays: number;
  remainingDays: number;
  targetFeeInr: number;
}): { proRatedCreditInr: number; amountDueInr: number; refundInr: number } {
  const safeTotal = Math.max(1, Math.round(input.totalDays));
  const safeRemaining = Math.min(safeTotal, Math.max(0, Math.round(input.remainingDays)));
  const credit = Math.round((Math.max(0, input.currentFeeInr) * safeRemaining) / safeTotal);
  const targetRemainingFee = Math.round((Math.max(0, input.targetFeeInr) * safeRemaining) / safeTotal);
  const diff = targetRemainingFee - credit;
  return {
    proRatedCreditInr: credit,
    amountDueInr: diff > 0 ? diff : 0,
    refundInr: diff < 0 ? Math.abs(diff) : 0,
  };
}

export function evaluateRenewalReminder(
  validUntilIso: string,
  nowIso: string,
): { daysRemaining: number; reminderBucket: 'EXPIRED' | 'URGENT_1D' | 'SOON_7D' | 'OK'; eligibleForRenewal: boolean } {
  const untilMs = Date.parse(validUntilIso);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(untilMs) || Number.isNaN(nowMs)) {
    return { daysRemaining: 0, reminderBucket: 'OK', eligibleForRenewal: false };
  }
  const daysRemaining = Math.ceil((untilMs - nowMs) / 86_400_000);
  if (daysRemaining < 0) return { daysRemaining, reminderBucket: 'EXPIRED', eligibleForRenewal: true };
  if (daysRemaining <= 1) return { daysRemaining, reminderBucket: 'URGENT_1D', eligibleForRenewal: true };
  if (daysRemaining <= 7) return { daysRemaining, reminderBucket: 'SOON_7D', eligibleForRenewal: true };
  return { daysRemaining, reminderBucket: 'OK', eligibleForRenewal: daysRemaining <= 30 };
}

export function evaluateFleetCompliance(
  compliance: FleetComplianceRecord | undefined,
  nowIso: string,
  warnDays = 30,
): ComplianceItemStatus[] {
  const fields: { key: keyof FleetComplianceRecord; label: string }[] = [
    { key: 'fitnessExpiryDate', label: 'Fitness Certificate' },
    { key: 'insuranceExpiryDate', label: 'Insurance Policy' },
    { key: 'pucExpiryDate', label: 'PUC Emission' },
    { key: 'driverLicenseExpiryDate', label: 'Driver License' },
  ];
  const nowMs = Date.parse(nowIso);

  return fields.map(({ key, label }) => {
    const expiryDate = compliance?.[key]?.trim();
    if (!expiryDate) {
      return { key, label, daysRemaining: null, state: 'MISSING' as ComplianceState };
    }
    const expMs = Date.parse(expiryDate);
    if (Number.isNaN(expMs) || Number.isNaN(nowMs)) {
      return { key, label, expiryDate, daysRemaining: null, state: 'MISSING' as ComplianceState };
    }
    const daysRemaining = Math.ceil((expMs - nowMs) / 86_400_000);
    const state: ComplianceState =
      daysRemaining < 0 ? 'EXPIRED' : daysRemaining <= warnDays ? 'EXPIRING_SOON' : 'VALID';
    return { key, label, expiryDate, daysRemaining, state };
  });
}

export function parseStudentRosterCsv(csvText: string): {
  valid: RosterStudentRecord[];
  errors: string[];
} {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { valid: [], errors: ['CSV file is empty.'] };

  const header = lines[0].toLowerCase();
  const hasHeader = header.includes('enrollment') || header.includes('name') || header.includes('email');
  const startIdx = hasHeader ? 1 : 0;

  const seen = new Set<string>();
  const valid: RosterStudentRecord[] = [];
  const errors: string[] = [];

  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const [rawEnroll = '', fullName = '', email = '', course = 'B.Tech', rawEligible = 'true'] = cols;
    const enrollmentNumber = rawEnroll.toUpperCase();
    if (!/^[A-Z0-9\-/]{3,40}$/.test(enrollmentNumber)) {
      errors.push(`Row ${i + 1}: Invalid enrollment ID "${rawEnroll}".`);
      continue;
    }
    if (seen.has(enrollmentNumber)) {
      errors.push(`Row ${i + 1}: Duplicate enrollment ID "${enrollmentNumber}".`);
      continue;
    }
    if (fullName.length < 2) {
      errors.push(`Row ${i + 1}: Missing student name for ${enrollmentNumber}.`);
      continue;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push(`Row ${i + 1}: Invalid email "${email}" for ${enrollmentNumber}.`);
      continue;
    }
    seen.add(enrollmentNumber);
    const eligible = !['false', '0', 'no', 'blocked', 'inactive'].includes(rawEligible.toLowerCase());
    valid.push({
      enrollmentNumber,
      fullName,
      email: email.toLowerCase(),
      course: course || 'B.Tech',
      eligible,
      reason: eligible ? undefined : 'Flagged ineligible in ERP roster',
    });
  }

  return { valid, errors };
}
