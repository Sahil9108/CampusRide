import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRotatingQrPayload,
  calculateProRatedTransfer,
  createSignedRotatingQrToken,
  detectDuplicateCrossBusScan,
  estimateStopEtaMinutes,
  evaluateFleetCompliance,
  evaluateRenewalReminder,
  evaluateTelemetryFix,
  parseStudentRosterCsv,
  pickActiveBusPing,
  verifySignedRotatingQrToken,
} from './cbpms-production';
import type { LiveSourcePing } from '../types/production';

function makePing(overrides: Partial<LiveSourcePing> = {}): LiveSourcePing {
  return {
    sourceRole: 'driver',
    busId: 'bus_ou_01',
    busNumber: 'OU-BUS-01',
    routeId: 'route_vijay_nagar',
    routeName: 'Vijay Nagar Express',
    uid: 'drv1',
    displayName: 'Rajesh',
    lat: 22.7533,
    lng: 75.8937,
    accuracyMeters: 15,
    speedKmh: 28,
    headingDeg: 90,
    tripActive: true,
    updatedAtMs: 1_000_000,
    ...overrides,
  };
}

test('pickActiveBusPing prioritizes fresh driver and promotes conductor on stale/degraded driver', () => {
  const now = 1_010_000;
  const driver = makePing({ sourceRole: 'driver', updatedAtMs: now - 5_000, accuracyMeters: 12 });
  const conductor = makePing({ sourceRole: 'conductor', uid: 'cnd1', updatedAtMs: now - 3_000, accuracyMeters: 10 });

  assert.equal(pickActiveBusPing('bus_ou_01', driver, conductor, now).sourceLabel, 'GPS: Driver');

  const staleDriver = makePing({ sourceRole: 'driver', updatedAtMs: now - 45_000 });
  const promotedStale = pickActiveBusPing('bus_ou_01', staleDriver, conductor, now);
  assert.equal(promotedStale.sourceLabel, 'GPS: Conductor (Backup)');
  assert.equal(promotedStale.stale, false);

  const degradedDriver = makePing({ sourceRole: 'driver', updatedAtMs: now - 4_000, accuracyMeters: 120 });
  const sharpConductor = makePing({ sourceRole: 'conductor', uid: 'cnd1', updatedAtMs: now - 4_000, accuracyMeters: 20 });
  assert.equal(
    pickActiveBusPing('bus_ou_01', degradedDriver, sharpConductor, now).sourceLabel,
    'GPS: Conductor (Backup)',
  );

  assert.equal(pickActiveBusPing('bus_ou_01', null, null, now).sourceLabel, 'OFFLINE');
});

test('evaluateTelemetryFix filters low accuracy, throttles <5s, and rejects >140 km/h spikes', () => {
  const prev = { lat: 22.75, lng: 75.89, updatedAtMs: 100_000 };

  assert.equal(
    evaluateTelemetryFix(prev, { lat: 22.7501, lng: 75.8901, accuracyMeters: 250, nowMs: 110_000 }).reason,
    'LOW_ACCURACY',
  );
  assert.equal(
    evaluateTelemetryFix(prev, { lat: 22.7501, lng: 75.8901, accuracyMeters: 15, nowMs: 102_000 }).reason,
    'THROTTLED',
  );
  // Jump ~11 km in 10 seconds -> impossible speed spike
  assert.equal(
    evaluateTelemetryFix(prev, { lat: 22.85, lng: 75.89, accuracyMeters: 15, nowMs: 110_000 }).reason,
    'SPEED_SPIKE',
  );
  const ok = evaluateTelemetryFix(prev, { lat: 22.7505, lng: 75.8902, accuracyMeters: 18, nowMs: 110_000 });
  assert.equal(ok.accept, true);
});

test('rotating HMAC QR token validates signature and enforces short TTL expiry', async () => {
  const nowMs = 1_700_000_000_000;
  const payload = buildRotatingQrPayload(
    {
      passId: 'app_1',
      passNumber: 'OU-2026-001',
      routeId: 'route_vijay_nagar',
      busId: 'bus_ou_01',
      busNumber: 'OU-BUS-01',
    },
    nowMs,
    45,
  );
  const token = await createSignedRotatingQrToken(payload, 'test-signing-secret');
  const valid = await verifySignedRotatingQrToken(token, 'test-signing-secret', nowMs + 10_000);
  assert.equal(valid.valid, true);
  assert.equal(valid.payload?.passNumber, 'OU-2026-001');

  const expired = await verifySignedRotatingQrToken(token, 'test-signing-secret', nowMs + 50_000);
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'EXPIRED');

  const badSig = await verifySignedRotatingQrToken(token, 'wrong-secret', nowMs + 5_000);
  assert.equal(badSig.valid, false);
  assert.equal(badSig.reason, 'BAD_SIGNATURE');
});

test('detectDuplicateCrossBusScan flags different buses within 30 minutes only', () => {
  const now = 2_000_000;
  const recent = [
    { passNumber: 'OU-2026-001', busNumber: 'OU-BUS-01', scannedAtMs: now - 10 * 60_000, result: 'ALLOWED' as const },
  ];
  assert.equal(detectDuplicateCrossBusScan(recent, 'OU-2026-001', 'OU-BUS-02', now).duplicate, true);
  assert.equal(detectDuplicateCrossBusScan(recent, 'OU-2026-001', 'OU-BUS-01', now).duplicate, false);
  assert.equal(detectDuplicateCrossBusScan(recent, 'OU-2026-001', 'OU-BUS-02', now + 40 * 60_000).duplicate, false);
});

test('calculateProRatedTransfer, evaluateRenewalReminder, and evaluateFleetCompliance compute accurately', () => {
  const upgrade = calculateProRatedTransfer({ currentFeeInr: 6000, totalDays: 180, remainingDays: 90, targetFeeInr: 8000 });
  assert.equal(upgrade.proRatedCreditInr, 3000);
  assert.equal(upgrade.amountDueInr, 1000);
  assert.equal(upgrade.refundInr, 0);

  const downgrade = calculateProRatedTransfer({ currentFeeInr: 6000, totalDays: 180, remainingDays: 90, targetFeeInr: 4000 });
  assert.equal(downgrade.refundInr, 1000);

  assert.equal(evaluateRenewalReminder('2026-12-23', '2026-12-22').reminderBucket, 'URGENT_1D');
  assert.equal(evaluateRenewalReminder('2026-12-27', '2026-12-22').reminderBucket, 'SOON_7D');

  const compliance = evaluateFleetCompliance(
    { fitnessExpiryDate: '2026-12-10', insuranceExpiryDate: '2027-01-05', pucExpiryDate: '2027-06-01' },
    '2026-12-22',
    30,
  );
  assert.equal(compliance[0].state, 'EXPIRED');
  assert.equal(compliance[1].state, 'EXPIRING_SOON');
  assert.equal(compliance[2].state, 'VALID');
  assert.equal(compliance[3].state, 'MISSING');
});

test('parseStudentRosterCsv validates rows, detects duplicates, and honors eligibility flags', () => {
  const csv = [
    'enrollmentNumber,fullName,email,course,eligible',
    'OU2024CS001,Aarav Sharma,aarav@ou.in,B.Tech,true',
    'OU2024CS001,Dup Row,dup@ou.in,B.Tech,true',
    'OU2024CS002,Riya Verma,riya@ou.in,MCA,false',
    'BAD,No Email,notanemail,B.Tech,true',
  ].join('\n');
  const parsed = parseStudentRosterCsv(csv);
  assert.equal(parsed.valid.length, 2);
  assert.equal(parsed.valid[1].eligible, false);
  assert.equal(parsed.errors.length, 2);
  assert.equal(estimateStopEtaMinutes(11, 0), 30);
});
