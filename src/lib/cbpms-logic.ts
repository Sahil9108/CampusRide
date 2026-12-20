import {
  FIELD_LIMITS,
  type ApplicationRecord,
  type ApplicationStatus,
  type BusPassRecord,
  type PassDuration,
  type PassStatus,
  type RouteRecord,
  type SystemSettingsRecord,
  type UserRole,
} from '../types/cbpms';

export const DEFAULT_SYSTEM_SETTINGS: Omit<SystemSettingsRecord, 'updatedAt'> = {
  monthlyFee: 1200,
  semesterFee: 6000,
  annualFee: 11000,
  maxUploadSizeMb: 5,
  requiredDocumentTypes: ['College ID Card', 'Fee Receipt', 'Aadhaar / Govt ID'],
  expiryReminderDays: 10,
  supportEmail: 'transport@orientaluniversity.in',
  supportPhone: '+91-731-2448600',
  seeded: false,
};

export function calculatePassFee(
  duration: PassDuration,
  settings: Pick<SystemSettingsRecord, 'monthlyFee' | 'semesterFee' | 'annualFee'> = DEFAULT_SYSTEM_SETTINGS,
): number {
  switch (duration) {
    case 'MONTHLY':
      return settings.monthlyFee;
    case 'SEMESTER':
      return settings.semesterFee;
    case 'ANNUAL':
      return settings.annualFee;
  }
}

export function computeExpiryDate(startDateIso: string, duration: PassDuration): string {
  const parts = startDateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    throw new Error('Invalid start date format. Expected YYYY-MM-DD.');
  }
  const [year, month, day] = parts;
  const dt = new Date(Date.UTC(year, month - 1, day));
  const monthsToAdd = duration === 'MONTHLY' ? 1 : duration === 'SEMESTER' ? 6 : 12;
  dt.setUTCMonth(dt.getUTCMonth() + monthsToAdd);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export function extendExpiryDate(currentValidUntilIso: string, monthsToExtend: number): string {
  const parts = currentValidUntilIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n)) || monthsToExtend <= 0) {
    throw new Error('Invalid renewal parameters.');
  }
  const [year, month, day] = parts;
  const dt = new Date(Date.UTC(year, month - 1, day));
  dt.setUTCMonth(dt.getUTCMonth() + monthsToExtend);
  return dt.toISOString().slice(0, 10);
}

export function computeEffectivePassStatus(
  pass: Pick<BusPassRecord, 'status' | 'validUntil'>,
  todayIso: string = new Date().toISOString().slice(0, 10),
): PassStatus {
  if (pass.status === 'SUSPENDED' || pass.status === 'REVOKED' || pass.status === 'EXPIRED') {
    return pass.status;
  }
  if (pass.validUntil < todayIso) {
    return 'EXPIRED';
  }
  return 'ACTIVE';
}

export function isPassExpiringSoon(
  validUntilIso: string,
  reminderDays: number,
  todayIso: string = new Date().toISOString().slice(0, 10),
): boolean {
  if (validUntilIso < todayIso) return false;
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const expiryMs = Date.parse(`${validUntilIso}T00:00:00Z`);
  if (Number.isNaN(todayMs) || Number.isNaN(expiryMs)) return false;
  const diffDays = Math.ceil((expiryMs - todayMs) / (1000 * 60 * 60 * 24));
  return diffDays >= 0 && diffDays <= reminderDays;
}

export function canTransitionApplicationStatus(
  current: ApplicationStatus,
  next: ApplicationStatus,
  actorRole: UserRole,
): { allowed: boolean; reason?: string } {
  if (current === next) {
    return { allowed: false, reason: 'Application is already in this status.' };
  }

  if (actorRole === 'STUDENT') {
    if (current === 'CORRECTION_REQUIRED' && next === 'PENDING') {
      return { allowed: true };
    }
    if ((current === 'PENDING' || current === 'CORRECTION_REQUIRED') && next === 'CANCELLED') {
      return { allowed: true };
    }
    return { allowed: false, reason: 'Students can only resubmit corrections or cancel pending applications.' };
  }

  if (actorRole === 'ADMIN') {
    const adminTransitions: Record<ApplicationStatus, ApplicationStatus[]> = {
      PENDING: ['UNDER_REVIEW', 'CORRECTION_REQUIRED', 'APPROVED', 'REJECTED'],
      UNDER_REVIEW: ['CORRECTION_REQUIRED', 'APPROVED', 'REJECTED'],
      CORRECTION_REQUIRED: ['UNDER_REVIEW', 'APPROVED', 'REJECTED'],
      APPROVED: [],
      REJECTED: [],
      CANCELLED: [],
    };
    if (adminTransitions[current].includes(next)) {
      return { allowed: true };
    }
    return { allowed: false, reason: `Cannot transition application from ${current} to ${next}.` };
  }

  return { allowed: false, reason: 'Transportation staff cannot modify application statuses.' };
}

export function validateRouteStopsSelection(
  route: RouteRecord,
  pickupStop: string,
  destinationStop: string,
): { valid: boolean; error?: string } {
  const pickup = route.stops.find((s) => s.stopName === pickupStop);
  const destination = route.stops.find((s) => s.stopName === destinationStop);
  if (!pickup) {
    return { valid: false, error: 'Please select a valid pickup stop from the selected route.' };
  }
  if (!destination) {
    return { valid: false, error: 'Please select a valid destination stop from the selected route.' };
  }
  if (pickup.stopName === destination.stopName) {
    return { valid: false, error: 'Pickup stop and destination stop must be different.' };
  }
  if (pickup.stopOrder >= destination.stopOrder) {
    return { valid: false, error: 'Destination stop must come after the pickup stop along this route.' };
  }
  return { valid: true };
}

export function filterRoutes(
  routes: RouteRecord[],
  searchQuery: string,
  destinationFilter: string,
  onlyActive: boolean = true,
): RouteRecord[] {
  const q = searchQuery.trim().toLowerCase();
  const dest = destinationFilter.trim().toLowerCase();

  return routes.filter((route) => {
    if (onlyActive && route.status !== 'ACTIVE') return false;
    if (dest && dest !== 'all' && route.destination.toLowerCase() !== dest) return false;
    if (!q) return true;

    const matchesRoute = route.routeName.toLowerCase().includes(q);
    const matchesBus = route.busNumber.toLowerCase().includes(q);
    const matchesStart = route.startLocation.toLowerCase().includes(q);
    const matchesDest = route.destination.toLowerCase().includes(q);
    const matchesStop = route.stops.some((s) => s.stopName.toLowerCase().includes(q));
    return matchesRoute || matchesBus || matchesStart || matchesDest || matchesStop;
  });
}

export interface StudentOnboardingInput {
  fullName: string;
  enrollmentNumber: string;
  phoneNumber: string;
  course: string;
  semester: string;
  termsAccepted: boolean;
}

export function validateStudentOnboarding(input: StudentOnboardingInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const fullName = input.fullName.trim();
  const enrollment = input.enrollmentNumber.trim();
  const phone = input.phoneNumber.trim();
  const course = input.course.trim();
  const semester = input.semester.trim();

  if (fullName.length < FIELD_LIMITS.fullNameMin || fullName.length > FIELD_LIMITS.fullNameMax) {
    errors.fullName = `Full name must be between ${FIELD_LIMITS.fullNameMin} and ${FIELD_LIMITS.fullNameMax} characters.`;
  }
  if (!/^[A-Za-z0-9\-/]{3,40}$/.test(enrollment)) {
    errors.enrollmentNumber = 'Enrollment number must be 3–40 alphanumeric characters (e.g., OU2024CS042).';
  }
  if (!/^[+\d][\d\s\-]{6,18}$/.test(phone)) {
    errors.phoneNumber = 'Enter a valid 10-digit mobile number.';
  }
  if (course.length < FIELD_LIMITS.courseMin || course.length > FIELD_LIMITS.courseMax) {
    errors.course = 'Select or enter your academic course.';
  }
  if (semester.length < FIELD_LIMITS.semesterMin || semester.length > FIELD_LIMITS.semesterMax) {
    errors.semester = 'Select your current semester.';
  }
  if (!input.termsAccepted) {
    errors.termsAccepted = 'You must accept the campus transportation rules to continue.';
  }
  return errors;
}

export interface ApplicationValidationInput {
  route?: RouteRecord;
  pickupStop: string;
  destinationStop: string;
  requestedStartDate: string;
  documentType: string;
  documentFileName: string;
  documentSizeKb: number;
  maxUploadSizeMb: number;
  todayIso?: string;
}

export function validateApplicationForm(input: ApplicationValidationInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const todayIso = input.todayIso ?? new Date().toISOString().slice(0, 10);

  if (!input.route) {
    errors.routeId = 'Select an active bus route.';
  } else if (input.route.status !== 'ACTIVE') {
    errors.routeId = 'Selected route is currently inactive.';
  } else {
    const stopCheck = validateRouteStopsSelection(input.route, input.pickupStop, input.destinationStop);
    if (!stopCheck.valid && stopCheck.error) {
      errors.stops = stopCheck.error;
    }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.requestedStartDate)) {
    errors.requestedStartDate = 'Select a valid pass start date.';
  } else if (input.requestedStartDate < todayIso) {
    errors.requestedStartDate = 'Start date cannot be in the past.';
  }

  if (!input.documentType.trim()) {
    errors.documentType = 'Select the supporting document type.';
  }

  if (!input.documentFileName.trim()) {
    errors.documentFile = 'Upload a supporting PDF, JPG, or PNG document.';
  } else {
    const lower = input.documentFileName.toLowerCase();
    const validExt = lower.endsWith('.pdf') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png');
    if (!validExt) {
      errors.documentFile = 'Unsupported file format. Only PDF, JPG, JPEG, and PNG files are permitted.';
    }
    const maxKb = input.maxUploadSizeMb * 1024;
    if (input.documentSizeKb <= 0 || input.documentSizeKb > maxKb) {
      errors.documentFile = `File size must be between 1 KB and ${input.maxUploadSizeMb} MB.`;
    }
  }

  return errors;
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OU';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function maskEnrollment(enrollmentNumber: string): string {
  const trimmed = enrollmentNumber.trim();
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-2)}`;
}

export function generateReferenceCode(prefix: string): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${y}${m}-${rand}`;
}

export function sanitizeImageUrl(rawUrl?: string | null): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function generateSecureToken(): string {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.getRandomValues) {
    throw new Error('Secure cryptographic random generator is unavailable.');
  }
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function buildApplicationsCsv(applications: ApplicationRecord[]): string {
  const headers = [
    'Application Number',
    'Student Name',
    'Enrollment Number',
    'Course',
    'Semester',
    'Route',
    'Bus Number',
    'Pickup Stop',
    'Destination Stop',
    'Duration',
    'Start Date',
    'Fee (INR)',
    'Status',
    'Reviewer',
    'Admin Remarks',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const app of applications) {
    lines.push(
      [
        app.applicationNumber,
        app.studentName,
        app.enrollmentNumber,
        app.studentCourse,
        app.studentSemester,
        app.routeName,
        app.busNumber,
        app.pickupStop,
        app.destinationStop,
        app.duration,
        app.requestedStartDate,
        app.feeAmount,
        app.status,
        app.reviewedByEmail ?? '',
        app.adminRemarks ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\n');
}

export const TRACKING_CONSTANTS = {
  liveThresholdMs: 2 * 60 * 1000,
  staleThresholdMs: 10 * 60 * 1000,
  minWriteIntervalMs: 5000,
  minMoveDistanceKm: 0.005,
} as const;

export function validateCoordinates(lat: number, lng: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function extractTimestampMs(raw: unknown): number | null {
  if (!raw) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof raw === 'object') {
    const candidate = raw as { toMillis?: () => number; seconds?: number };
    if (typeof candidate.toMillis === 'function') {
      return candidate.toMillis();
    }
    if (typeof candidate.seconds === 'number' && Number.isFinite(candidate.seconds)) {
      return candidate.seconds * 1000;
    }
  }
  return null;
}

export function getLocationFreshness(
  updatedAtMs: number | null,
  isSharing: boolean,
  nowMs: number = Date.now(),
): 'LIVE' | 'STALE' | 'OFFLINE' {
  if (!isSharing || updatedAtMs === null || !Number.isFinite(updatedAtMs)) {
    return 'OFFLINE';
  }
  const ageMs = Math.max(0, nowMs - updatedAtMs);
  if (ageMs <= TRACKING_CONSTANTS.liveThresholdMs) {
    return 'LIVE';
  }
  if (ageMs <= TRACKING_CONSTANTS.staleThresholdMs) {
    return 'STALE';
  }
  return 'OFFLINE';
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const rKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return rKm * c;
}

export function formatDistanceKm(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return '—';
  if (distanceKm < 1) {
    return `${Math.round(distanceKm * 1000)} m`;
  }
  return `${distanceKm.toFixed(1)} km`;
}

export function shouldThrottleLocationWrite(
  lastSent: { lat: number; lng: number; sentAtMs: number } | null,
  nextLat: number,
  nextLng: number,
  nowMs: number,
  minIntervalMs: number = TRACKING_CONSTANTS.minWriteIntervalMs,
  minMoveKm: number = TRACKING_CONSTANTS.minMoveDistanceKm,
): boolean {
  if (!lastSent) return false;
  const elapsedMs = nowMs - lastSent.sentAtMs;
  if (elapsedMs < 0) return false;
  if (elapsedMs >= minIntervalMs) {
    return false;
  }
  const movedKm = haversineDistanceKm(lastSent.lat, lastSent.lng, nextLat, nextLng);
  return movedKm < minMoveKm;
}

export function formatRelativeAge(updatedAtMs: number | null, nowMs: number = Date.now()): string {
  if (updatedAtMs === null || !Number.isFinite(updatedAtMs)) return 'No signal yet';
  const diffSec = Math.max(0, Math.floor((nowMs - updatedAtMs) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export function canRoleShareBusLocation(role: UserRole): boolean {
  return role === 'STAFF' || role === 'ADMIN';
}

export type PostLoginAction =
  | 'STAY_STAFF_UNAUTHORIZED'
  | 'GO_ONBOARDING_STAFF'
  | 'GO_ONBOARDING_STUDENT'
  | 'GO_STAFF_PORTAL'
  | 'GO_ADMIN_PORTAL'
  | 'GO_STUDENT_PORTAL';

export function resolvePostLoginAction(
  loginMode: 'STUDENT' | 'STAFF',
  effectiveRole: UserRole,
  hasProfile: boolean,
): PostLoginAction {
  if (loginMode === 'STAFF' && effectiveRole === 'STUDENT') {
    return 'STAY_STAFF_UNAUTHORIZED';
  }
  if (!hasProfile) {
    return effectiveRole === 'STAFF' ? 'GO_ONBOARDING_STAFF' : 'GO_ONBOARDING_STUDENT';
  }
  if (effectiveRole === 'ADMIN') return 'GO_ADMIN_PORTAL';
  if (effectiveRole === 'STAFF') return 'GO_STAFF_PORTAL';
  return 'GO_STUDENT_PORTAL';
}


