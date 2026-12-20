import React, { useMemo, useState } from 'react';
import { CheckCircle2, Database, FileText, Search, ShieldCheck, X } from 'lucide-react';
import { computeEffectivePassStatus } from '../lib/cbpms-logic';
import {
  issuePassForApplication,
  reviewApplication,
  seedSampleFleetAndRoutes,
} from '../services/firestore-service';
import type {
  ApplicationRecord,
  ApplicationStatus,
  BusPassRecord,
  BusRecord,
  RouteRecord,
  UserAccount,
} from '../types/cbpms';
import { StatusText } from './StatusText';

export function AdminDashboard({
  account,
  students,
  buses,
  routes,
  applications,
  passes,
  fleetInDatabase = true,
  onNavigate,
  onRefreshAll,
  onNotify,
}: {
  account: UserAccount;
  students: UserAccount[];
  buses: BusRecord[];
  routes: RouteRecord[];
  applications: ApplicationRecord[];
  passes: BusPassRecord[];
  fleetInDatabase?: boolean;
  onNavigate: (view: string) => void;
  onRefreshAll: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [seeding, setSeeding] = useState(false);

  const pendingCount = applications.filter(
    (a) => a.status === 'PENDING' || a.status === 'UNDER_REVIEW',
  ).length;
  const approvedCount = applications.filter((a) => a.status === 'APPROVED').length;
  const rejectedCount = applications.filter((a) => a.status === 'REJECTED').length;
  const activePassesCount = passes.filter(
    (p) => computeEffectivePassStatus(p) === 'ACTIVE',
  ).length;

  const statusBreakdown = useMemo(() => {
    const counts: Record<ApplicationStatus, number> = {
      PENDING: 0,
      UNDER_REVIEW: 0,
      CORRECTION_REQUIRED: 0,
      APPROVED: 0,
      REJECTED: 0,
      CANCELLED: 0,
    };
    applications.forEach((a) => {
      counts[a.status] = (counts[a.status] || 0) + 1;
    });
    const maxVal = Math.max(1, ...Object.values(counts));
    return [
      { label: 'Pending', count: counts.PENDING, color: 'bg-[#F59E0B]', pct: (counts.PENDING / maxVal) * 100 },
      { label: 'Under Review', count: counts.UNDER_REVIEW, color: 'bg-[#3B82F6]', pct: (counts.UNDER_REVIEW / maxVal) * 100 },
      { label: 'Correction', count: counts.CORRECTION_REQUIRED, color: 'bg-[#A855F7]', pct: (counts.CORRECTION_REQUIRED / maxVal) * 100 },
      { label: 'Approved', count: counts.APPROVED, color: 'bg-[#22C55E]', pct: (counts.APPROVED / maxVal) * 100 },
      { label: 'Rejected', count: counts.REJECTED, color: 'bg-[#EF4444]', pct: (counts.REJECTED / maxVal) * 100 },
    ];
  }, [applications]);

  async function handleSeedFleet() {
    setSeeding(true);
    try {
      await seedSampleFleetAndRoutes(account.uid, account.email);
      onNotify('success', 'Initialized Oriental University buses, routes, and settings.');
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to initialize sample fleet.');
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#AAB4CC]/15 pb-5">
        <div>
          <p className="text-xs font-medium text-[#00E5FF]">Transport Administration</p>
          <h1 className="font-display text-2xl font-bold text-white mt-0.5">
            Admin Control Center
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!fleetInDatabase && (
            <button
              type="button"
              onClick={handleSeedFleet}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#00E5FF]/50 text-xs font-semibold text-[#00E5FF] hover:bg-[#00E5FF]/10 disabled:opacity-60"
            >
              <Database className="w-4 h-4" />
              <span>{seeding ? 'Seeding Fleet...' : 'Initialize Sample Fleet & Routes'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('admin-applications')}
            className="px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] whitespace-nowrap"
          >
            Review Applications ({pendingCount})
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Registered Students</p>
          <p className="font-mono-tabular text-2xl font-semibold text-white mt-1">
            {students.filter((s) => s.role === 'STUDENT').length}
          </p>
        </div>
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Fleet Buses / Routes</p>
          <p className="font-mono-tabular text-2xl font-semibold text-white mt-1">
            {buses.length} / {routes.length}
          </p>
        </div>
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Pending / Approved / Rejected</p>
          <p className="font-mono-tabular text-xl font-semibold text-white mt-1">
            <span className="text-[#F59E0B]">{pendingCount}</span>
            {' · '}
            <span className="text-[#22C55E]">{approvedCount}</span>
            {' · '}
            <span className="text-[#EF4444]">{rejectedCount}</span>
          </p>
        </div>
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Active Digital Passes</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#00E5FF] mt-1">
            {activePassesCount}
          </p>
        </div>
      </div>

      {/* Charts + Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">
              Application Pipeline Distribution
            </h2>
            <span className="font-mono-tabular text-xs text-[#AAB4CC]">
              {applications.length} Total
            </span>
          </div>
          <div className="space-y-3.5">
            {statusBreakdown.map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-[#AAB4CC]">{item.label}</span>
                  <span className="font-mono-tabular text-white">{item.count}</span>
                </div>
                <div className="h-2 rounded-full bg-[#080B18] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${item.color}`}
                    style={{ width: `${item.count === 0 ? 0 : Math.max(6, item.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">Quick Management</h2>
          <div className="grid grid-cols-1 gap-2.5">
            {[
              { label: 'Review Pending Applications', view: 'admin-applications' },
              { label: 'Manage Fleet Buses', view: 'admin-buses' },
              { label: 'Configure Routes & Stops', view: 'admin-routes' },
              { label: 'Manage Issued Passes', view: 'admin-passes' },
              { label: 'Export Compliance Reports', view: 'admin-reports' },
            ].map((item) => (
              <button
                key={item.view}
                type="button"
                onClick={() => onNavigate(item.view)}
                className="w-full text-left px-4 py-3 rounded-lg bg-[#080B18] border border-[#AAB4CC]/15 text-sm text-white hover:border-[#00E5FF]/50 hover:text-[#00E5FF] transition-colors"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Applications */}
      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-lg font-semibold text-white">Latest Applications</h2>
        {applications.length === 0 ? (
          <p className="text-sm text-[#AAB4CC]">No student applications recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Ref No.</th>
                  <th className="py-2.5 pr-4 font-medium">Student</th>
                  <th className="py-2.5 pr-4 font-medium">Route</th>
                  <th className="py-2.5 pr-4 font-medium">Fee</th>
                  <th className="py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#AAB4CC]/10">
                {applications.slice(0, 6).map((app) => (
                  <tr key={app.id}>
                    <td className="py-2.5 pr-4 font-mono-tabular text-white">
                      {app.applicationNumber}
                    </td>
                    <td className="py-2.5 pr-4 text-white">
                      {app.studentName}{' '}
                      <span className="font-mono-tabular text-xs text-[#AAB4CC]">
                        ({app.enrollmentNumber})
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-[#AAB4CC]">{app.routeName}</td>
                    <td className="py-2.5 pr-4 font-mono-tabular text-white">
                      ₹{app.feeAmount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5">
                      <StatusText status={app.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminApplications({
  account,
  applications,
  passes,
  students,
  onRefreshAll,
  onNotify,
}: {
  account: UserAccount;
  applications: ApplicationRecord[];
  passes: BusPassRecord[];
  students: UserAccount[];
  onRefreshAll: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedApp, setSelectedApp] = useState<ApplicationRecord | null>(null);
  const [remarks, setRemarks] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const issuedAppIds = useMemo(() => new Set(passes.map((p) => p.applicationId)), [passes]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.applicationNumber.toLowerCase().includes(q) ||
        a.studentName.toLowerCase().includes(q) ||
        a.enrollmentNumber.toLowerCase().includes(q) ||
        a.routeName.toLowerCase().includes(q)
      );
    });
  }, [applications, search, statusFilter]);

  async function handleReview(
    app: ApplicationRecord,
    nextStatus: 'UNDER_REVIEW' | 'CORRECTION_REQUIRED' | 'APPROVED' | 'REJECTED',
  ) {
    if ((nextStatus === 'REJECTED' || nextStatus === 'CORRECTION_REQUIRED') && remarks.trim().length < 4) {
      onNotify('error', 'Please enter a clear explanation in remarks before rejecting or requesting corrections.');
      return;
    }
    setActionBusy(true);
    try {
      await reviewApplication(app, nextStatus, remarks, account.uid, account.email);
      onNotify('success', `Application ${app.applicationNumber} updated to ${nextStatus}.`);
      setSelectedApp(null);
      setRemarks('');
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update application.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleIssuePass(app: ApplicationRecord) {
    setActionBusy(true);
    try {
      const stu = students.find((s) => s.uid === app.studentUid);
      const issued = await issuePassForApplication(
        app,
        stu?.photoUrl,
        account.uid,
        account.email,
      );
      onNotify('success', `Issued digital bus pass ${issued.passNumber}.`);
      setSelectedApp(null);
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to issue bus pass.');
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#AAB4CC]/15 pb-4">
        <h1 className="font-display text-2xl font-bold text-white">Manage Applications</h1>
        <p className="text-sm text-[#AAB4CC] mt-1">
          Review student documents, record decisions, and issue digital passes for approved applications.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
        <div className="sm:col-span-8 relative">
          <Search className="w-4 h-4 text-[#AAB4CC] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search applications"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by application ID, student name, enrollment, or route..."
            className="w-full rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 pl-10 pr-4 py-2.5 text-sm text-white placeholder-[#AAB4CC]/55"
          />
        </div>
        <div className="sm:col-span-4">
          <select
            aria-label="Filter applications by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white"
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="UNDER_REVIEW">Under Review</option>
            <option value="CORRECTION_REQUIRED">Correction Required</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
      </div>

      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
            <tr>
              <th className="py-3 px-4 font-medium">Reference</th>
              <th className="py-3 px-4 font-medium">Student</th>
              <th className="py-3 px-4 font-medium">Route & Stops</th>
              <th className="py-3 px-4 font-medium">Duration</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#AAB4CC]/10">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-[#AAB4CC]">
                  No applications match your filters.
                </td>
              </tr>
            ) : (
              filtered.map((app) => {
                const hasPass = issuedAppIds.has(app.id);
                return (
                  <tr key={app.id} className="hover:bg-[#151D35]/60">
                    <td className="py-3 px-4 font-mono-tabular text-white">
                      {app.applicationNumber}
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-white font-medium">{app.studentName}</p>
                      <p className="font-mono-tabular text-xs text-[#AAB4CC]">
                        {app.enrollmentNumber}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-white">{app.busNumber}</p>
                      <p className="text-xs text-[#AAB4CC]">
                        {app.pickupStop} to {app.destinationStop}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#AAB4CC]">
                      {app.duration} · ₹{app.feeAmount}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText status={app.status} />
                      {hasPass && (
                        <span className="block text-[11px] text-[#00E5FF] mt-0.5">
                          Pass Issued
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedApp(app);
                          setRemarks(app.adminRemarks ?? '');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#00E5FF]/40 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10 whitespace-nowrap"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Review Drawer / Modal */}
      {selectedApp && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-app-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="bg-[#10162B] border border-[#AAB4CC]/20 rounded-xl max-w-xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-[#AAB4CC]/15 pb-3">
              <div>
                <p className="font-mono-tabular text-xs text-[#00E5FF]">
                  {selectedApp.applicationNumber}
                </p>
                <h2 id="review-app-title" className="font-display text-xl font-bold text-white">
                  Application Review
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                aria-label="Close review modal"
                className="text-[#AAB4CC] hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-[#AAB4CC]">Student</dt>
                <dd className="text-white font-medium">{selectedApp.studentName}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#AAB4CC]">Enrollment & Course</dt>
                <dd className="font-mono-tabular text-white">
                  {selectedApp.enrollmentNumber} · {selectedApp.studentCourse}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#AAB4CC]">Route & Bus</dt>
                <dd className="text-white">
                  {selectedApp.busNumber} · {selectedApp.routeName}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#AAB4CC]">Stops</dt>
                <dd className="text-white">
                  {selectedApp.pickupStop} to {selectedApp.destinationStop}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#AAB4CC]">Duration & Start</dt>
                <dd className="font-mono-tabular text-white">
                  {selectedApp.duration} · {selectedApp.requestedStartDate}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#AAB4CC]">Submitted Document</dt>
                <dd className="text-white flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>
                    {selectedApp.documentType} ({selectedApp.documentFileName}, {selectedApp.documentSizeKb} KB)
                  </span>
                </dd>
              </div>
            </dl>

            {(selectedApp.status === 'PENDING' ||
              selectedApp.status === 'UNDER_REVIEW' ||
              selectedApp.status === 'CORRECTION_REQUIRED') && (
              <div className="space-y-4 border-t border-[#AAB4CC]/15 pt-4">
                <div>
                  <label htmlFor="admin-remarks" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                    Administrator Remarks (Required for Rejection / Correction)
                  </label>
                  <textarea
                    id="admin-remarks"
                    rows={3}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Enter verification note or correction instructions..."
                    className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 p-3 text-sm text-white"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  {selectedApp.status === 'PENDING' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleReview(selectedApp, 'UNDER_REVIEW')}
                      className="px-3.5 py-2 rounded-lg border border-[#3B82F6]/50 text-xs font-medium text-[#3B82F6] hover:bg-[#3B82F6]/10"
                    >
                      Mark Under Review
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleReview(selectedApp, 'CORRECTION_REQUIRED')}
                    className="px-3.5 py-2 rounded-lg border border-[#F59E0B]/50 text-xs font-medium text-[#F59E0B] hover:bg-[#F59E0B]/10"
                  >
                    Request Correction
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleReview(selectedApp, 'REJECTED')}
                    className="px-3.5 py-2 rounded-lg bg-[#EF4444] text-white text-xs font-semibold hover:bg-[#DC2626]"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleReview(selectedApp, 'APPROVED')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#22C55E] text-[#080B18] text-xs font-semibold hover:bg-[#16A34A]"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Approve Application</span>
                  </button>
                </div>
              </div>
            )}

            {selectedApp.status === 'APPROVED' && !issuedAppIds.has(selectedApp.id) && (
              <div className="border-t border-[#AAB4CC]/15 pt-4 flex items-center justify-between gap-4">
                <p className="text-xs text-[#AAB4CC]">
                  Application is approved and eligible for digital pass issuance.
                </p>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleIssuePass(selectedApp)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{actionBusy ? 'Issuing...' : 'Issue Digital Pass'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
