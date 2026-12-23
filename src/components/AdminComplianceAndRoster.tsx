import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  evaluateFleetCompliance,
  parseStudentRosterCsv,
} from '../lib/cbpms-production';
import {
  fetchAllBusCompliance,
  saveBusComplianceRecord,
  saveStudentRosterBatch,
} from '../services/production-service';
import type { BusRecord, UserAccount } from '../types/cbpms';
import type {
  FleetComplianceRecord,
  RosterStudentRecord,
} from '../types/production';

interface AdminComplianceAndRosterProps {
  account: UserAccount;
  buses: BusRecord[];
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function AdminComplianceAndRoster({
  account,
  buses,
  onNotify,
}: AdminComplianceAndRosterProps) {
  const [complianceByBus, setComplianceByBus] = useState<Record<string, FleetComplianceRecord>>({});
  const [editingBusId, setEditingBusId] = useState<string>('');
  const [draft, setDraft] = useState<FleetComplianceRecord>({});
  const [savingCompliance, setSavingCompliance] = useState(false);

  const [csvText, setCsvText] = useState('');
  const [parsedRoster, setParsedRoster] = useState<{ valid: RosterStudentRecord[]; errors: string[] } | null>(null);
  const [importingRoster, setImportingRoster] = useState(false);

  useEffect(() => {
    void fetchAllBusCompliance().then(setComplianceByBus);
  }, []);

  function startEditCompliance(busId: string) {
    setEditingBusId(busId);
    setDraft(complianceByBus[busId] ?? {});
  }

  async function handleSaveCompliance(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBusId) return;
    setSavingCompliance(true);
    try {
      await saveBusComplianceRecord(editingBusId, draft);
      setComplianceByBus((prev) => ({ ...prev, [editingBusId]: draft }));
      onNotify('success', 'Fleet compliance dates updated.');
      setEditingBusId('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save compliance dates.');
    } finally {
      setSavingCompliance(false);
    }
  }

  function handleParseCsv(raw: string) {
    setCsvText(raw);
    if (!raw.trim()) {
      setParsedRoster(null);
      return;
    }
    setParsedRoster(parseStudentRosterCsv(raw));
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    handleParseCsv(text);
  }

  async function handleImportRoster() {
    if (!parsedRoster || parsedRoster.valid.length === 0) return;
    setImportingRoster(true);
    try {
      const count = await saveStudentRosterBatch(parsedRoster.valid, account.email);
      onNotify('success', `Imported ${count} student roster records for ERP enrollment verification.`);
      setCsvText('');
      setParsedRoster(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to import roster.');
    } finally {
      setImportingRoster(false);
    }
  }

  const nowIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-8">
      <div className="border-b border-[#AAB4CC]/15 pb-4">
        <h2 className="font-display text-xl font-bold text-white">
          Fleet Compliance & ERP Roster Verification
        </h2>
        <p className="text-xs text-[#AAB4CC] mt-1">
          Track statutory bus documents (Fitness, Insurance, PUC, Driver License) and bulk-import verified student enrollments.
        </p>
      </div>

      {/* Fleet Compliance Tracking */}
      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#00E5FF]" />
          <h3 className="font-display text-base font-semibold text-white">
            Statutory Compliance Expiry Alerts
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#AAB4CC]/15 text-[#AAB4CC]">
              <tr>
                <th className="py-2 pr-3 font-medium">Bus</th>
                <th className="py-2 pr-3 font-medium">Fitness</th>
                <th className="py-2 pr-3 font-medium">Insurance</th>
                <th className="py-2 pr-3 font-medium">PUC</th>
                <th className="py-2 pr-3 font-medium">Driver License</th>
                <th className="py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#AAB4CC]/10">
              {buses.map((bus) => {
                const items = evaluateFleetCompliance(complianceByBus[bus.id], nowIso, 30);
                return (
                  <tr key={bus.id}>
                    <td className="py-2.5 pr-3 font-mono-tabular text-[#00E5FF] whitespace-nowrap">
                      {bus.busNumber}
                    </td>
                    {items.map((item) => (
                      <td key={item.key} className="py-2.5 pr-3 whitespace-nowrap">
                        {item.state === 'EXPIRED' ? (
                          <span className="inline-flex items-center gap-1 text-[#EF4444] font-semibold">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Expired ({item.expiryDate})</span>
                          </span>
                        ) : item.state === 'EXPIRING_SOON' ? (
                          <span className="text-[#F59E0B] font-medium">
                            {item.daysRemaining}d left ({item.expiryDate})
                          </span>
                        ) : item.state === 'VALID' ? (
                          <span className="text-[#22C55E]">{item.expiryDate}</span>
                        ) : (
                          <span className="text-[#AAB4CC]/60">Not set</span>
                        )}
                      </td>
                    ))}
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => startEditCompliance(bus.id)}
                        className="text-[#00E5FF] hover:underline"
                      >
                        Update Dates
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {editingBusId && (
          <form
            onSubmit={handleSaveCompliance}
            className="bg-[#080B18] border border-[#00E5FF]/30 rounded-lg p-4 space-y-3"
          >
            <p className="text-xs font-semibold text-white">
              Update compliance dates for{' '}
              <span className="text-[#00E5FF] font-mono-tabular">
                {buses.find((b) => b.id === editingBusId)?.busNumber}
              </span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {(
                [
                  ['fitnessExpiryDate', 'Fitness Certificate'],
                  ['insuranceExpiryDate', 'Insurance Policy'],
                  ['pucExpiryDate', 'PUC Emission'],
                  ['driverLicenseExpiryDate', 'Driver License'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="space-y-1 block text-[#AAB4CC]">
                  <span>{label}</span>
                  <input
                    type="date"
                    value={draft[key] ?? ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [key]: e.target.value }))}
                    className="w-full rounded bg-[#10162B] border border-[#AAB4CC]/20 px-2.5 py-1.5 text-white"
                  />
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingBusId('')}
                className="px-3 py-1.5 rounded border border-[#AAB4CC]/25 text-xs text-[#AAB4CC] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCompliance}
                className="px-4 py-1.5 rounded bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] disabled:opacity-60"
              >
                {savingCompliance ? 'Saving...' : 'Save Dates'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Bulk CSV Student Roster Import */}
      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#00E5FF]" />
            <h3 className="font-display text-base font-semibold text-white">
              Bulk CSV Student Roster Import (ERP Verification)
            </h3>
          </div>
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#00E5FF]/40 text-xs text-[#00E5FF] hover:bg-[#00E5FF]/10 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Upload CSV File</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void handleFileUpload(e)}
            />
          </label>
        </div>
        <p className="text-xs text-[#AAB4CC]">
          Format: <code className="font-mono text-white">enrollmentNumber,fullName,email,course,eligible</code> (marks blocked/ineligible students before pass issuance).
        </p>

        <textarea
          rows={4}
          aria-label="CSV student roster input"
          value={csvText}
          onChange={(e) => handleParseCsv(e.target.value)}
          placeholder={'enrollmentNumber,fullName,email,course,eligible\nOU2024CS001,Aarav Sharma,aarav@orientaluniversity.in,B.Tech CSE,true\nOU2024CS002,Riya Verma,riya@orientaluniversity.in,B.Tech CSE,false'}
          className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 p-3 text-xs font-mono-tabular text-white placeholder-[#AAB4CC]/40 focus:border-[#00E5FF]"
        />

        {parsedRoster && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#080B18] border border-[#AAB4CC]/15 rounded-lg p-3 text-xs">
            <div className="space-y-1">
              <p className="text-[#22C55E] flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{parsedRoster.valid.length} valid roster row(s) ready to import</span>
              </p>
              {parsedRoster.errors.length > 0 && (
                <p className="text-[#F59E0B]">
                  {parsedRoster.errors.length} skipped: {parsedRoster.errors[0]}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={importingRoster || parsedRoster.valid.length === 0}
              onClick={() => void handleImportRoster()}
              className="px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] disabled:opacity-60"
            >
              {importingRoster ? 'Importing...' : 'Import to ERP Roster'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
