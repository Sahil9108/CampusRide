import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { computeEffectivePassStatus } from '../lib/cbpms-logic';
import { detectDuplicateCrossBusScan } from '../lib/cbpms-production';
import {
  cacheAllowListEntries,
  countCachedAllowList,
  enqueueBoardingScan,
  getAllOfflineScans,
  lookupOfflineAllowList,
  markScansSynced,
} from '../lib/offline-boarding';
import { auth } from '../lib/firebase';
import { fetchAllPasses, verifyPassByToken } from '../services/firestore-service';
import { syncBoardingScansToFirestore } from '../services/production-service';
import type { BusRecord, PassVerificationRecord, RouteRecord, UserRole } from '../types/cbpms';
import type { BoardingScanRecord, OfflineAllowListEntry } from '../types/production';
import { StatusText } from './StatusText';

interface PassVerifyViewProps {
  initialToken?: string;
  userRole?: UserRole;
  routes?: RouteRecord[];
  buses?: BusRecord[];
}

export function PassVerifyView({
  initialToken = '',
  userRole,
  routes = [],
  buses = [],
}: PassVerifyViewProps) {
  const isStaffOrAdmin = userRole === 'STAFF' || userRole === 'ADMIN';
  const [tokenInput, setTokenInput] = useState(initialToken);
  const [selectedBusNumber, setSelectedBusNumber] = useState(buses[0]?.busNumber ?? '');
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [result, setResult] = useState<PassVerificationRecord | null>(null);
  const [duplicateAlert, setDuplicateAlert] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [cachedCount, setCachedCount] = useState(0);
  const [caching, setCaching] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [recentScans, setRecentScans] = useState<BoardingScanRecord[]>([]);

  const loadOfflineState = useCallback(async () => {
    const [count, scans] = await Promise.all([countCachedAllowList(), getAllOfflineScans()]);
    setCachedCount(count);
    setRecentScans(scans);
  }, []);

  useEffect(() => {
    if (!selectedBusNumber && buses.length > 0) {
      setSelectedBusNumber(buses[0].busNumber);
    }
  }, [buses, selectedBusNumber]);

  const handleSyncQueue = useCallback(async () => {
    if (!isStaffOrAdmin || !isOnline) return;
    setSyncing(true);
    try {
      const scans = await getAllOfflineScans();
      const syncedIds = await syncBoardingScansToFirestore(scans);
      if (syncedIds.length > 0) {
        await markScansSynced(syncedIds);
        await loadOfflineState();
      }
    } catch {
      // Keep scans queued until next reconnect
    } finally {
      setSyncing(false);
    }
  }, [isOnline, isStaffOrAdmin, loadOfflineState]);

  useEffect(() => {
    void loadOfflineState();
    const onOnline = () => {
      setIsOnline(true);
      void handleSyncQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [handleSyncQueue, loadOfflineState]);

  async function handleCacheAllowList() {
    if (!isStaffOrAdmin) return;
    setCaching(true);
    try {
      const allPasses = await fetchAllPasses();
      const nowMs = Date.now();
      const entries: OfflineAllowListEntry[] = allPasses.map((p) => ({
        verificationToken: p.verificationToken,
        passId: p.id,
        passNumber: p.passNumber,
        studentInitials: p.studentName
          .split(' ')
          .filter(Boolean)
          .slice(0, 2)
          .map((n) => n[0]?.toUpperCase() ?? '')
          .join(''),
        enrollmentMasked: `****${p.enrollmentNumber.slice(-4)}`,
        busNumber: p.busNumber,
        routeName: p.routeName,
        validFrom: p.validFrom,
        validUntil: p.validUntil,
        status: computeEffectivePassStatus(p),
        cachedAtMs: nowMs,
      }));
      await cacheAllowListEntries(entries);
      await loadOfflineState();
    } catch {
      setErrorMsg('Unable to refresh offline allow-list. Check admin/staff connection.');
    } finally {
      setCaching(false);
    }
  }

  async function runVerification(tokenToCheck: string) {
    const clean = tokenToCheck.trim();
    if (!clean) {
      setErrorMsg('Enter a QR pass verification token.');
      return;
    }
    setErrorMsg('');
    setDuplicateAlert('');
    setLoading(true);
    setSearched(true);

    let record: PassVerificationRecord | null = null;
    let verifiedOffline = false;

    try {
      if (isOnline && !clean.startsWith('cr1.')) {
        record = await verifyPassByToken(clean);
      } else if (clean.startsWith('cr1.')) {
        // Rotating HMAC-SHA256 token preview (full signature check runs server-side via verifyRotatingQrTokenFn)
        const parts = clean.split('.');
        if (parts.length === 3) {
          const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parts[1].length / 4) * 4, '=');
          const payload = JSON.parse(atob(b64)) as {
            passNumber?: string;
            busNumber?: string;
            exp?: number;
          };
          const expired = typeof payload.exp === 'number' && Math.floor(Date.now() / 1000) > payload.exp;
          if (expired) {
            setErrorMsg('This rotating QR code has expired (anti-fraud TTL). Ask the student to show the refreshed QR.');
            setResult(null);
            setLoading(false);
            return;
          }
          setErrorMsg('Rotating token format detected. Authoritative HMAC verification requires the Cloud Functions endpoint.');
        }
      }

      if (!record) {
        const cached = await lookupOfflineAllowList(clean);
        if (cached) {
          verifiedOffline = true;
          record = {
            token: cached.verificationToken,
            passNumber: cached.passNumber,
            studentInitials: cached.studentInitials,
            enrollmentMasked: cached.enrollmentMasked,
            busNumber: cached.busNumber,
            routeName: cached.routeName,
            validFrom: cached.validFrom,
            validUntil: cached.validUntil,
            status: cached.status,
          };
        }
      }

      setResult(record);

      // Record boarding scan in IndexedDB for staff/admin with 30-min cross-bus duplicate detection
      if (isStaffOrAdmin && selectedBusNumber) {
        const nowMs = Date.now();
        const scans = await getAllOfflineScans();
        let scanResult: BoardingScanRecord['result'] = 'DENIED_INVALID';
        let note = '';

        if (record) {
          const eff = computeEffectivePassStatus(record);
          if (eff === 'ACTIVE') {
            const dup = detectDuplicateCrossBusScan(scans, record.passNumber, selectedBusNumber, nowMs);
            if (dup.duplicate) {
              scanResult = 'DUPLICATE_CROSS_BUS';
              note = `Flagged: also scanned on ${dup.previousBusNumber} ${dup.minutesAgo}m ago`;
              setDuplicateAlert(note);
            } else {
              scanResult = 'ALLOWED';
            }
          } else {
            scanResult = 'DENIED_EXPIRED';
          }
        }

        const scanRecord: BoardingScanRecord = {
          id: `scan_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
          passNumber: record?.passNumber ?? 'UNKNOWN',
          tokenHash: clean.slice(0, 12),
          busNumber: selectedBusNumber,
          routeName: record?.routeName ?? '',
          scannerUid: auth.currentUser?.uid ?? 'offline-staff',
          scannedAtMs: nowMs,
          result: scanResult,
          offline: verifiedOffline || !isOnline,
          synced: false,
          note,
        };
        await enqueueBoardingScan(scanRecord);
        await loadOfflineState();
      }
    } catch {
      setErrorMsg('Unable to verify pass token at this time.');
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialToken) {
      setTokenInput(initialToken);
      void runVerification(initialToken);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialToken]);

  const effectiveStatus = result ? computeEffectivePassStatus(result) : null;
  const isValidActive = effectiveStatus === 'ACTIVE' && !duplicateAlert;
  const pendingSyncCount = recentScans.filter((s) => !s.synced).length;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#AAB4CC]/15 pb-6">
        <div className="space-y-2">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Digital Bus Pass Verification
          </h1>
          <p className="text-sm text-[#AAB4CC]">
            Supports static and rotating anti-fraud QR tokens with offline IndexedDB conductor verification and 30-minute cross-bus duplicate detection.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono-tabular">
          {isOnline ? (
            <span className="inline-flex items-center gap-1.5 text-[#22C55E]">
              <Wifi className="w-3.5 h-3.5" />
              ONLINE
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[#F59E0B]">
              <WifiOff className="w-3.5 h-3.5" />
              OFFLINE MODE
            </span>
          )}
        </div>
      </div>

      {isStaffOrAdmin && (
        <div className="bg-[#10162B] border border-[#00E5FF]/25 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-[#AAB4CC]">
              Cached Allow-List: <strong className="text-white font-mono-tabular">{cachedCount}</strong>
            </span>
            <span className="text-[#AAB4CC]">
              Pending Sync: <strong className="text-[#F59E0B] font-mono-tabular">{pendingSyncCount}</strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={caching || !isOnline}
              onClick={() => void handleCacheAllowList()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#00E5FF]/40 text-[#00E5FF] hover:bg-[#00E5FF]/10 disabled:opacity-50"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{caching ? 'Caching...' : 'Cache Allow-List'}</span>
            </button>
            <button
              type="button"
              disabled={syncing || !isOnline || pendingSyncCount === 0}
              onClick={() => void handleSyncQueue()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00E5FF] text-[#080B18] font-semibold hover:bg-[#38EDFF] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>Sync Scans ({pendingSyncCount})</span>
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runVerification(tokenInput);
        }}
        className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          {isStaffOrAdmin && buses.length > 0 && (
            <div className="sm:col-span-4 space-y-1.5">
              <label htmlFor="scanner-bus-select" className="block text-xs font-medium text-[#AAB4CC]">
                Boarding Bus
              </label>
              <select
                id="scanner-bus-select"
                value={selectedBusNumber}
                onChange={(e) => setSelectedBusNumber(e.target.value)}
                className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2.5 text-sm font-mono-tabular text-white focus:border-[#00E5FF]"
              >
                {buses.map((b) => (
                  <option key={b.id} value={b.busNumber}>
                    {b.busNumber}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className={isStaffOrAdmin && buses.length > 0 ? 'sm:col-span-5 space-y-1.5' : 'sm:col-span-9 space-y-1.5'}>
            <label htmlFor="verify-token-input" className="block text-xs font-medium text-[#AAB4CC]">
              QR Verification Token
            </label>
            <div className="relative">
              <QrCode className="w-4 h-4 text-[#AAB4CC] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="verify-token-input"
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste verification token or rotating cr1.* token..."
                className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 pl-10 pr-4 py-2.5 text-sm font-mono-tabular text-white placeholder-[#AAB4CC]/50 focus:border-[#00E5FF]"
              />
            </div>
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#00E5FF] text-[#080B18] text-sm font-semibold hover:bg-[#38EDFF] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Search className="w-4 h-4" />
              <span>{loading ? 'Verifying...' : 'Verify Pass'}</span>
            </button>
          </div>
        </div>
        {errorMsg && (
          <p className="text-xs text-[#F59E0B]" role="alert">
            {errorMsg}
          </p>
        )}
      </form>

      {duplicateAlert && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-[#EF4444]" />
          <div>
            <p className="font-semibold text-white">Cross-Bus Duplicate Scan Flagged</p>
            <p className="text-xs mt-0.5">{duplicateAlert}</p>
          </div>
        </div>
      )}

      {searched && !loading && (
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
          {!result ? (
            <div className="flex items-start gap-3 text-[#EF4444]">
              <ShieldAlert className="w-6 h-6 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="font-display text-lg font-semibold text-white">
                  Pass Record Not Found
                </h2>
                <p className="text-sm text-[#AAB4CC]">
                  No officially issued bus pass matched this verification token. Do not permit boarding without a valid digital pass.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#AAB4CC]/10 pb-4">
                <div className="flex items-center gap-3">
                  {isValidActive ? (
                    <CheckCircle2 className="w-6 h-6 text-[#22C55E] shrink-0" />
                  ) : (
                    <ShieldAlert className="w-6 h-6 text-[#EF4444] shrink-0" />
                  )}
                  <div>
                    <h2 className="font-display text-lg font-semibold text-white">
                      {isValidActive
                        ? 'Valid Boarding Pass'
                        : duplicateAlert
                          ? 'Duplicate Scan Warning'
                          : 'Pass Not Eligible for Boarding'}
                    </h2>
                    <p className="font-mono-tabular text-xs text-[#AAB4CC]">{result.passNumber}</p>
                  </div>
                </div>
                {effectiveStatus && <StatusText status={effectiveStatus} />}
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-[#AAB4CC]">Pass Holder Initials</dt>
                  <dd className="text-white font-medium mt-0.5">{result.studentInitials}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#AAB4CC]">Masked Enrollment</dt>
                  <dd className="font-mono-tabular text-white mt-0.5">{result.enrollmentMasked}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#AAB4CC]">Assigned Bus</dt>
                  <dd className="font-mono-tabular text-[#00E5FF] mt-0.5">{result.busNumber}</dd>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <dt className="text-xs text-[#AAB4CC]">Route</dt>
                  <dd className="text-white mt-0.5">{result.routeName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#AAB4CC]">Valid From</dt>
                  <dd className="font-mono-tabular text-white mt-0.5">{result.validFrom}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#AAB4CC]">Valid Until</dt>
                  <dd className="font-mono-tabular text-white mt-0.5">{result.validUntil}</dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      )}

      {isStaffOrAdmin && recentScans.length > 0 && (
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-3">
          <h2 className="font-display text-base font-semibold text-white">
            Recent Boarding Scans (IndexedDB Queue)
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#AAB4CC]/15 text-[#AAB4CC]">
                <tr>
                  <th className="py-2 pr-3 font-medium">Pass</th>
                  <th className="py-2 pr-3 font-medium">Bus</th>
                  <th className="py-2 pr-3 font-medium">Result</th>
                  <th className="py-2 pr-3 font-medium">Sync</th>
                  <th className="py-2 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#AAB4CC]/10">
                {recentScans.slice(0, 10).map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-3 font-mono-tabular text-white">{s.passNumber}</td>
                    <td className="py-2 pr-3 font-mono-tabular text-[#00E5FF]">{s.busNumber}</td>
                    <td className="py-2 pr-3 font-mono-tabular">
                      <span
                        className={
                          s.result === 'ALLOWED'
                            ? 'text-[#22C55E]'
                            : s.result === 'DUPLICATE_CROSS_BUS'
                              ? 'text-[#EF4444] font-semibold'
                              : 'text-[#F59E0B]'
                        }
                      >
                        {s.result}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-[#AAB4CC]">{s.synced ? 'Synced' : 'Queued'}</td>
                    <td className="py-2 text-[#AAB4CC]">{s.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isStaffOrAdmin && (
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Staff Transit Roster & Active Fleet
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Bus</th>
                  <th className="py-2.5 pr-4 font-medium">Route</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Capacity</th>
                  <th className="py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#AAB4CC]/10">
                {routes.map((route) => {
                  const bus = buses.find((b) => b.id === route.busId);
                  return (
                    <tr key={route.id}>
                      <td className="py-2.5 pr-4 font-mono-tabular text-[#00E5FF]">
                        {route.busNumber}
                      </td>
                      <td className="py-2.5 pr-4 text-white">{route.routeName}</td>
                      <td className="py-2.5 pr-4 font-mono-tabular text-right text-[#AAB4CC]">
                        {bus ? `${bus.capacity} seats` : '—'}
                      </td>
                      <td className="py-2.5">
                        <StatusText status={route.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
