import React, { useEffect, useState } from 'react';
import { CheckCircle2, QrCode, Search, ShieldAlert } from 'lucide-react';
import { computeEffectivePassStatus } from '../lib/cbpms-logic';
import { verifyPassByToken } from '../services/firestore-service';
import type { BusRecord, PassVerificationRecord, RouteRecord, UserRole } from '../types/cbpms';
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
  const [tokenInput, setTokenInput] = useState(initialToken);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [result, setResult] = useState<PassVerificationRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  async function runVerification(tokenToCheck: string) {
    const clean = tokenToCheck.trim();
    if (!clean) {
      setErrorMsg('Enter a QR pass verification token.');
      return;
    }
    setErrorMsg('');
    setLoading(true);
    setSearched(true);
    try {
      const record = await verifyPassByToken(clean);
      setResult(record);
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
  }, [initialToken]);

  const effectiveStatus = result ? computeEffectivePassStatus(result) : null;
  const isValidActive = effectiveStatus === 'ACTIVE';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="space-y-2 border-b border-[#AAB4CC]/15 pb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Digital Bus Pass Verification
        </h1>
        <p className="text-sm text-[#AAB4CC]">
          Enter or scan a pass verification token to confirm boarding validity. Public verification displays minimal anonymized pass fields.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runVerification(tokenInput);
        }}
        className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4"
      >
        <label htmlFor="verify-token-input" className="block text-xs font-medium text-[#AAB4CC]">
          QR Verification Token
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <QrCode className="w-4 h-4 text-[#AAB4CC] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="verify-token-input"
              type="text"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Paste verification token from digital pass QR..."
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 pl-10 pr-4 py-2.5 text-sm font-mono-tabular text-white placeholder-[#AAB4CC]/50 focus:border-[#00E5FF]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#00E5FF] text-[#080B18] text-sm font-semibold hover:bg-[#38EDFF] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <Search className="w-4 h-4" />
            <span>{loading ? 'Verifying...' : 'Verify Pass'}</span>
          </button>
        </div>
        {errorMsg && (
          <p className="text-xs text-[#EF4444]" role="alert">
            {errorMsg}
          </p>
        )}
      </form>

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
                      {isValidActive ? 'Valid Boarding Pass' : 'Pass Not Eligible for Boarding'}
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

      {(userRole === 'STAFF' || userRole === 'ADMIN') && (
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
