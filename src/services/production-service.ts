import { onValue, ref, set, type Unsubscribe as RtdbUnsubscribe } from 'firebase/database';
import {
  collection,
  doc,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  getDocs,
} from 'firebase/firestore';
import { db, rtdb } from '../lib/firebase';
import type {
  BoardingScanRecord,
  FleetComplianceRecord,
  LiveSourcePing,
  RosterStudentRecord,
  TelemetrySourceRole,
} from '../types/production';

/**
 * Publishes high-frequency GPS telemetry to Firebase Realtime Database when configured.
 * Returns true if written to RTDB, false if RTDB is not configured (caller can fall back to Firestore).
 */
export async function publishDualSourcePingToRtdb(ping: LiveSourcePing): Promise<boolean> {
  if (!rtdb) return false;
  const path = `liveBuses/${ping.busId}/sources/${ping.sourceRole}`;
  await set(ref(rtdb, path), {
    ...ping,
    updatedAtMs: Date.now(),
  });
  return true;
}

/**
 * Subscribes to both driver and conductor RTDB sources for all buses.
 */
export function subscribeToDualSourcePings(
  onUpdate: (sourcesByBus: Record<string, { driver?: LiveSourcePing; conductor?: LiveSourcePing }>) => void,
): RtdbUnsubscribe | null {
  if (!rtdb) return null;
  const rootRef = ref(rtdb, 'liveBuses');
  return onValue(rootRef, (snapshot) => {
    const raw = (snapshot.val() ?? {}) as Record<
      string,
      { sources?: { driver?: LiveSourcePing; conductor?: LiveSourcePing } }
    >;
    const mapped: Record<string, { driver?: LiveSourcePing; conductor?: LiveSourcePing }> = {};
    for (const [busId, entry] of Object.entries(raw)) {
      mapped[busId] = {
        driver: entry?.sources?.driver,
        conductor: entry?.sources?.conductor,
      };
    }
    onUpdate(mapped);
  });
}

export async function syncBoardingScansToFirestore(scans: BoardingScanRecord[]): Promise<string[]> {
  const unsynced = scans.filter((s) => !s.synced).slice(0, 100);
  if (unsynced.length === 0) return [];
  const batch = writeBatch(db);
  for (const scan of unsynced) {
    batch.set(doc(db, 'boarding_scans', scan.id), {
      passNumber: scan.passNumber,
      tokenHash: scan.tokenHash,
      busNumber: scan.busNumber,
      routeName: scan.routeName,
      scannerUid: scan.scannerUid,
      scannedAtMs: scan.scannedAtMs,
      result: scan.result,
      offline: scan.offline,
      note: scan.note ?? '',
      syncedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  return unsynced.map((s) => s.id);
}

export async function saveStudentRosterBatch(
  rows: RosterStudentRecord[],
  actorEmail: string,
): Promise<number> {
  if (rows.length === 0) return 0;
  const chunk = rows.slice(0, 200);
  const batch = writeBatch(db);
  for (const row of chunk) {
    batch.set(doc(db, 'student_roster', row.enrollmentNumber), {
      ...row,
      importedByEmail: actorEmail,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  return chunk.length;
}

export async function saveBusComplianceRecord(
  busId: string,
  compliance: FleetComplianceRecord,
): Promise<void> {
  await setDoc(
    doc(db, 'bus_compliance', busId),
    {
      ...compliance,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export async function fetchAllBusCompliance(): Promise<Record<string, FleetComplianceRecord>> {
  try {
    const snap = await getDocs(query(collection(db, 'bus_compliance'), limit(100)));
    const result: Record<string, FleetComplianceRecord> = {};
    for (const d of snap.docs) {
      result[d.id] = d.data() as FleetComplianceRecord;
    }
    return result;
  } catch {
    return {};
  }
}

export type { TelemetrySourceRole };
