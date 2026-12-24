import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDisplayTrackingStatus,
  parseActiveTrip,
  serializeActiveTrip,
  shouldAutoResumeTrip,
  type PersistedActiveTrip,
} from './active-trip';

const sampleTrip: PersistedActiveTrip = {
  uid: 'staff-uid-1',
  busId: 'bus-01',
  busNumber: 'OU-BUS-01',
  routeId: 'route-01',
  routeName: 'Vijay Nagar Express',
  sourceRole: 'driver',
  startedAt: '2026-12-24T08:00:00.000Z',
  lastLat: 22.7196,
  lastLng: 75.8577,
  lastAccuracyM: 12,
  lastSpeedKmh: 28.4,
  lastHeadingDeg: 180,
  lastUpdatedAtMs: 1_700_000_000_000,
};

test('serializeActiveTrip and parseActiveTrip round-trip valid records and reject invalid ones', () => {
  const encoded = serializeActiveTrip(sampleTrip);
  const decoded = parseActiveTrip(encoded);
  assert.deepEqual(decoded, sampleTrip);

  assert.equal(parseActiveTrip(null), null);
  assert.equal(parseActiveTrip('not-json'), null);
  assert.equal(parseActiveTrip(JSON.stringify({ uid: 'only-uid' })), null);
  assert.equal(
    parseActiveTrip(JSON.stringify({ ...sampleTrip, sourceRole: 'student' })),
    null,
  );
  // Out-of-range coordinates are cleared rather than corrupting state
  const badCoords = parseActiveTrip(JSON.stringify({ ...sampleTrip, lastLat: 999 }));
  assert.ok(badCoords);
  assert.equal(badCoords.lastLat, null);
  assert.equal(badCoords.lastLng, null);
});

test('shouldAutoResumeTrip enforces matching user, role, and assigned bus', () => {
  assert.equal(shouldAutoResumeTrip(sampleTrip, 'staff-uid-1', 'STAFF', ['OU-BUS-01']), true);
  assert.equal(shouldAutoResumeTrip(sampleTrip, 'staff-uid-1', 'STAFF', ['ou-bus-01']), true);
  assert.equal(shouldAutoResumeTrip(sampleTrip, 'staff-uid-1', 'STAFF', ['OU-BUS-02']), false);
  assert.equal(shouldAutoResumeTrip(sampleTrip, 'other-uid', 'STAFF', ['OU-BUS-01']), false);
  assert.equal(shouldAutoResumeTrip(sampleTrip, 'staff-uid-1', 'STUDENT', ['OU-BUS-01']), false);
  assert.equal(shouldAutoResumeTrip(sampleTrip, 'staff-uid-1', 'ADMIN', []), true);
  assert.equal(shouldAutoResumeTrip(null, 'staff-uid-1', 'ADMIN', []), false);
});

test('getDisplayTrackingStatus keeps bus active in background until explicitly stopped', () => {
  const now = 1_700_000_000_000;
  // Fresh active ping
  assert.equal(getDisplayTrackingStatus(now - 20_000, true, now), 'LIVE');
  assert.equal(getDisplayTrackingStatus(now - 2 * 60_000, true, now), 'LIVE');
  // Driver closed tab or phone screen locked: still marked ACTIVE_BG until turned off
  assert.equal(getDisplayTrackingStatus(now - 5 * 60_000, true, now), 'ACTIVE_BG');
  assert.equal(getDisplayTrackingStatus(now - 45 * 60_000, true, now), 'ACTIVE_BG');
  // Explicitly turned off by driver/conductor
  assert.equal(getDisplayTrackingStatus(now - 5_000, false, now), 'OFFLINE');
  // Never sent any signal
  assert.equal(getDisplayTrackingStatus(null, true, now), 'OFFLINE');
});
