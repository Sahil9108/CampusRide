import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApplicationsCsv,
  calculatePassFee,
  canRoleShareBusLocation,
  canTransitionApplicationStatus,
  computeEffectivePassStatus,
  computeExpiryDate,
  escapeCsvCell,
  extendExpiryDate,
  filterRoutes,
  formatDistanceKm,
  formatRelativeAge,
  generateSecureToken,
  getLocationFreshness,
  haversineDistanceKm,
  maskEnrollment,
  resolvePostLoginAction,
  sanitizeImageUrl,
  shouldThrottleLocationWrite,
  validateApplicationForm,
  validateCoordinates,
  validateRouteStopsSelection,
  validateStudentOnboarding,
} from './cbpms-logic';
import type { RouteRecord } from '../types/cbpms';

const sampleRoute: RouteRecord = {
  id: 'route-1',
  routeName: 'Vijay Nagar -> Oriental University',
  busId: 'bus-1',
  busNumber: 'OU-BUS-01',
  startLocation: 'Vijay Nagar Square',
  destination: 'Oriental University Campus',
  status: 'ACTIVE',
  stops: [
    { stopOrder: 1, stopName: 'Vijay Nagar Square', arrivalTime: '07:30', departureTime: '07:35' },
    { stopOrder: 2, stopName: 'LIG Square', arrivalTime: '07:48', departureTime: '07:50' },
    { stopOrder: 3, stopName: 'Bhawarkua Square', arrivalTime: '08:05', departureTime: '08:08' },
    { stopOrder: 4, stopName: 'Oriental University Campus', arrivalTime: '08:30', departureTime: '08:30' },
  ],
};

test('calculatePassFee maps durations accurately', () => {
  assert.equal(calculatePassFee('MONTHLY'), 1200);
  assert.equal(calculatePassFee('SEMESTER'), 6000);
  assert.equal(calculatePassFee('ANNUAL'), 11000);
});

test('computeExpiryDate and extendExpiryDate calculate exact dates', () => {
  assert.equal(computeExpiryDate('2026-07-01', 'MONTHLY'), '2026-07-31');
  assert.equal(computeExpiryDate('2026-07-01', 'SEMESTER'), '2026-12-31');
  assert.equal(extendExpiryDate('2026-07-31', 1), '2026-08-31');
});

test('computeEffectivePassStatus detects expired passes while keeping suspended/revoked', () => {
  assert.equal(computeEffectivePassStatus({ status: 'ACTIVE', validUntil: '2026-12-31' }, '2026-12-16'), 'ACTIVE');
  assert.equal(computeEffectivePassStatus({ status: 'ACTIVE', validUntil: '2026-12-10' }, '2026-12-16'), 'EXPIRED');
  assert.equal(computeEffectivePassStatus({ status: 'SUSPENDED', validUntil: '2027-01-31' }, '2026-12-16'), 'SUSPENDED');
  assert.equal(computeEffectivePassStatus({ status: 'REVOKED', validUntil: '2027-01-31' }, '2026-12-16'), 'REVOKED');
});

test('canTransitionApplicationStatus enforces strict role-based state transitions', () => {
  assert.equal(canTransitionApplicationStatus('PENDING', 'APPROVED', 'STUDENT').allowed, false);
  assert.equal(canTransitionApplicationStatus('CORRECTION_REQUIRED', 'PENDING', 'STUDENT').allowed, true);
  assert.equal(canTransitionApplicationStatus('PENDING', 'CANCELLED', 'STUDENT').allowed, true);
  assert.equal(canTransitionApplicationStatus('APPROVED', 'CANCELLED', 'STUDENT').allowed, false);
  assert.equal(canTransitionApplicationStatus('PENDING', 'APPROVED', 'ADMIN').allowed, true);
  assert.equal(canTransitionApplicationStatus('APPROVED', 'REJECTED', 'ADMIN').allowed, false);
  assert.equal(canTransitionApplicationStatus('PENDING', 'APPROVED', 'STAFF').allowed, false);
});

test('validateRouteStopsSelection requires ordered distinct stops on the selected route', () => {
  assert.equal(
    validateRouteStopsSelection(sampleRoute, 'LIG Square', 'Oriental University Campus').valid,
    true,
  );
  assert.equal(
    validateRouteStopsSelection(sampleRoute, 'LIG Square', 'LIG Square').valid,
    false,
  );
  assert.equal(
    validateRouteStopsSelection(sampleRoute, 'Bhawarkua Square', 'LIG Square').valid,
    false,
  );
});

test('filterRoutes filters by route name, bus number, stop, and destination', () => {
  const routes: RouteRecord[] = [
    sampleRoute,
    {
      ...sampleRoute,
      id: 'route-2',
      routeName: 'Rajwada -> Oriental University',
      busNumber: 'OU-BUS-02',
      status: 'INACTIVE',
    },
  ];
  assert.equal(filterRoutes(routes, 'Bhawarkua', 'all', true).length, 1);
  assert.equal(filterRoutes(routes, 'OU-BUS-02', 'all', true).length, 0);
  assert.equal(filterRoutes(routes, 'OU-BUS-02', 'all', false).length, 1);
});

test('validateStudentOnboarding and validateApplicationForm catch invalid inputs', () => {
  const onboardErrs = validateStudentOnboarding({
    fullName: 'A',
    enrollmentNumber: '1',
    phoneNumber: '123',
    course: '',
    semester: '',
    termsAccepted: false,
  });
  assert.ok(onboardErrs.fullName);
  assert.ok(onboardErrs.enrollmentNumber);
  assert.ok(onboardErrs.phoneNumber);
  assert.ok(onboardErrs.termsAccepted);

  const appErrs = validateApplicationForm({
    route: sampleRoute,
    pickupStop: 'LIG Square',
    destinationStop: 'Oriental University Campus',
    requestedStartDate: '2026-12-01',
    documentType: 'College ID Card',
    documentFileName: 'virus.exe',
    documentSizeKb: 100,
    maxUploadSizeMb: 5,
    todayIso: '2026-12-16',
  });
  assert.ok(appErrs.requestedStartDate);
  assert.ok(appErrs.documentFile);
});

test('maskEnrollment and buildApplicationsCsv produce expected safe outputs', () => {
  assert.equal(maskEnrollment('OU2024CS042'), 'OU20****42');
  const csv = buildApplicationsCsv([
    {
      id: 'app1',
      applicationNumber: 'APP-202612-ABC',
      studentUid: 'u1',
      studentName: 'Aarav Sharma',
      enrollmentNumber: 'OU2024CS042',
      studentCourse: 'B.Tech CSE',
      studentSemester: '5th',
      routeId: 'route-1',
      routeName: 'Vijay Nagar -> Oriental University',
      busNumber: 'OU-BUS-01',
      pickupStop: 'LIG Square',
      destinationStop: 'Oriental University Campus',
      duration: 'SEMESTER',
      requestedStartDate: '2026-12-20',
      feeAmount: 6000,
      documentType: 'College ID Card',
      documentFileName: 'id_card.pdf',
      documentSizeKb: 320,
      status: 'APPROVED',
      adminRemarks: 'Verified, valid ID',
      reviewedByEmail: 'admin@orientaluniversity.in',
    },
  ]);
  assert.match(csv, /APP-202612-ABC/);
  assert.match(csv, /"Verified, valid ID"/);
});

test('security helpers sanitize image URLs, neutralize CSV formulas, and generate cryptographic tokens', () => {
  assert.equal(sanitizeImageUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeImageUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeImageUrl('https://orientaluniversity.in/avatar.png'), 'https://orientaluniversity.in/avatar.png');
  assert.equal(sanitizeImageUrl('/src/assets/images/default.jpg'), '/src/assets/images/default.jpg');

  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell('+SUM(A1)'), "'+SUM(A1)");
  assert.equal(escapeCsvCell('@IMPORTXML'), "'@IMPORTXML");

  const t1 = generateSecureToken();
  const t2 = generateSecureToken();
  assert.equal(t1.length, 36);
  assert.notEqual(t1, t2);
});

test('validateCoordinates enforces valid geographic latitude and longitude ranges', () => {
  assert.equal(validateCoordinates(22.7196, 75.8577), true);
  assert.equal(validateCoordinates(-90, -180), true);
  assert.equal(validateCoordinates(90, 180), true);
  assert.equal(validateCoordinates(91, 75), false);
  assert.equal(validateCoordinates(22, 181), false);
  assert.equal(validateCoordinates(Number.NaN, 75), false);
  assert.equal(validateCoordinates(22, Number.POSITIVE_INFINITY), false);
});

test('getLocationFreshness classifies LIVE, STALE, and OFFLINE accurately', () => {
  const now = 1_700_000_000_000;
  assert.equal(getLocationFreshness(now - 30_000, true, now), 'LIVE');
  assert.equal(getLocationFreshness(now - 2 * 60_000, true, now), 'LIVE');
  assert.equal(getLocationFreshness(now - 3 * 60_000, true, now), 'STALE');
  assert.equal(getLocationFreshness(now - 10 * 60_000, true, now), 'STALE');
  assert.equal(getLocationFreshness(now - 11 * 60_000, true, now), 'OFFLINE');
  assert.equal(getLocationFreshness(now - 5_000, false, now), 'OFFLINE');
  assert.equal(getLocationFreshness(null, true, now), 'OFFLINE');
});

test('haversineDistanceKm and formatDistanceKm compute expected distances', () => {
  assert.equal(haversineDistanceKm(22.7, 75.8, 22.7, 75.8), 0);
  // Roughly 1 degree latitude ~= 111.2 km
  const approxDegLatKm = haversineDistanceKm(22, 75, 23, 75);
  assert.ok(approxDegLatKm > 110 && approxDegLatKm < 112);
  assert.equal(formatDistanceKm(0.45), '450 m');
  assert.equal(formatDistanceKm(3.26), '3.3 km');
});

test('shouldThrottleLocationWrite protects Firestore write quota while allowing movement and interval updates', () => {
  const t0 = 1_700_000_000_000;
  assert.equal(shouldThrottleLocationWrite(null, 22.7, 75.8, t0), false);
  assert.equal(
    shouldThrottleLocationWrite({ lat: 22.7, lng: 75.8, sentAtMs: t0 }, 22.7, 75.8, t0 + 2000),
    true,
  );
  assert.equal(
    shouldThrottleLocationWrite({ lat: 22.7, lng: 75.8, sentAtMs: t0 }, 22.7, 75.8, t0 + 5000),
    false,
  );
  assert.equal(
    shouldThrottleLocationWrite({ lat: 22.7, lng: 75.8, sentAtMs: t0 }, 22.701, 75.8, t0 + 1000),
    false,
  );
});

test('formatRelativeAge produces clean human-readable timestamps', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatRelativeAge(null, now), 'No signal yet');
  assert.equal(formatRelativeAge(now - 4_000, now), 'Just now');
  assert.equal(formatRelativeAge(now - 42_000, now), '42s ago');
  assert.equal(formatRelativeAge(now - 5 * 60_000, now), '5m ago');
  assert.equal(formatRelativeAge(now - 2 * 60 * 60_000, now), '2h ago');
});

test('canRoleShareBusLocation blocks students and allows staff/admin only', () => {
  assert.equal(canRoleShareBusLocation('STUDENT'), false);
  assert.equal(canRoleShareBusLocation('STAFF'), true);
  assert.equal(canRoleShareBusLocation('ADMIN'), true);
});

test('resolvePostLoginAction enforces staff verification and prevents student escalation', () => {
  assert.equal(resolvePostLoginAction('STAFF', 'STUDENT', false), 'STAY_STAFF_UNAUTHORIZED');
  assert.equal(resolvePostLoginAction('STAFF', 'STUDENT', true), 'STAY_STAFF_UNAUTHORIZED');
  assert.equal(resolvePostLoginAction('STAFF', 'STAFF', false), 'GO_ONBOARDING_STAFF');
  assert.equal(resolvePostLoginAction('STAFF', 'STAFF', true), 'GO_STAFF_PORTAL');
  assert.equal(resolvePostLoginAction('STAFF', 'ADMIN', true), 'GO_ADMIN_PORTAL');
  assert.equal(resolvePostLoginAction('STUDENT', 'STUDENT', false), 'GO_ONBOARDING_STUDENT');
  assert.equal(resolvePostLoginAction('STUDENT', 'STUDENT', true), 'GO_STUDENT_PORTAL');
  assert.equal(resolvePostLoginAction('STUDENT', 'STAFF', true), 'GO_STAFF_PORTAL');
});


