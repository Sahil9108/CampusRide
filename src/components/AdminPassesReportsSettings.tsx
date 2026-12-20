import React, { useMemo, useState } from 'react';
import { Download, Printer, Search } from 'lucide-react';
import { buildApplicationsCsv, computeEffectivePassStatus } from '../lib/cbpms-logic';
import {
  approveStaffAccessRequest,
  rejectStaffAccessRequest,
  saveStaffMember,
  toggleUserActiveStatus,
  updatePassLifecycle,
  updateSystemSettings,
} from '../services/firestore-service';
import type {
  ApplicationRecord,
  AuditLogRecord,
  BusPassRecord,
  BusRecord,
  RouteRecord,
  StaffAccessRequestRecord,
  StaffMember,
  SystemSettingsRecord,
  UserAccount,
} from '../types/cbpms';
import { ConfirmModal, StatusText } from './StatusText';

export function AdminStudentsView({
  account,
  students,
  onRefreshAll,
  onNotify,
}: {
  account: UserAccount;
  students: UserAccount[];
  onRefreshAll: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('ALL');
  const [toggleTarget, setToggleTarget] = useState<UserAccount | null>(null);

  const studentAccounts = students.filter((s) => s.role === 'STUDENT');
  const courses = Array.from(new Set(studentAccounts.map((s) => s.course)));

  const filtered = studentAccounts.filter((s) => {
    if (courseFilter !== 'ALL' && s.course !== courseFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.fullName.toLowerCase().includes(q) ||
      s.enrollmentNumber.toLowerCase().includes(q) ||
      s.email.toLowerCase().includes(q)
    );
  });

  async function confirmToggle() {
    if (!toggleTarget) return;
    try {
      await toggleUserActiveStatus(toggleTarget, !toggleTarget.isActive, account.uid, account.email);
      onNotify(
        'success',
        `${toggleTarget.fullName} is now ${!toggleTarget.isActive ? 'active' : 'deactivated'}.`,
      );
      setToggleTarget(null);
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update student status.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#AAB4CC]/15 pb-4">
        <h1 className="font-display text-2xl font-bold text-white">Manage Students</h1>
        <p className="text-sm text-[#AAB4CC] mt-1">
          Search registered student profiles by enrollment number, course, or email.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
        <div className="sm:col-span-8 relative">
          <Search className="w-4 h-4 text-[#AAB4CC] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search students"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student name, enrollment number, or email..."
            className="w-full rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 pl-10 pr-4 py-2.5 text-sm text-white"
          />
        </div>
        <div className="sm:col-span-4">
          <select
            aria-label="Filter students by course"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="w-full rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white"
          >
            <option value="ALL">All Courses</option>
            {courses.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
            <tr>
              <th className="py-3 px-4 font-medium">Enrollment</th>
              <th className="py-3 px-4 font-medium">Student</th>
              <th className="py-3 px-4 font-medium">Course & Sem</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#AAB4CC]/10">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-[#AAB4CC]">
                  No student records found.
                </td>
              </tr>
            ) : (
              filtered.map((stu) => (
                <tr key={stu.uid}>
                  <td className="py-3 px-4 font-mono-tabular text-[#00E5FF]">
                    {stu.enrollmentNumber}
                  </td>
                  <td className="py-3 px-4">
                    <p className="text-white font-medium">{stu.fullName}</p>
                    <p className="text-xs text-[#AAB4CC]">{stu.email}</p>
                  </td>
                  <td className="py-3 px-4 text-[#AAB4CC]">
                    {stu.course} · {stu.semester}
                  </td>
                  <td className="py-3 px-4">
                    <StatusText status={stu.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => setToggleTarget(stu)}
                      className="text-xs text-[#AAB4CC] hover:text-white underline"
                    >
                      {stu.isActive ? 'Deactivate' : 'Reactivate'}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={Boolean(toggleTarget)}
        title={toggleTarget?.isActive ? 'Deactivate Student Account' : 'Reactivate Student Account'}
        message={`Confirm changing account access for ${toggleTarget?.fullName ?? ''} (${toggleTarget?.enrollmentNumber ?? ''})?`}
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Reactivate'}
        destructive={Boolean(toggleTarget?.isActive)}
        onConfirm={confirmToggle}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}

export function AdminPassesView({
  account,
  passes,
  onRefreshAll,
  onNotify,
}: {
  account: UserAccount;
  passes: BusPassRecord[];
  onRefreshAll: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<BusPassRecord | null>(null);

  const filtered = passes.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.passNumber.toLowerCase().includes(q) ||
      p.studentName.toLowerCase().includes(q) ||
      p.enrollmentNumber.toLowerCase().includes(q) ||
      p.busNumber.toLowerCase().includes(q)
    );
  });

  async function handleAction(pass: BusPassRecord, action: 'RENEW' | 'SUSPEND' | 'REVOKED' | 'ACTIVATE') {
    try {
      await updatePassLifecycle(pass, action, account.uid, account.email, 1);
      onNotify('success', `Pass ${pass.passNumber} updated (${action}).`);
      setRevokeTarget(null);
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update pass.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#AAB4CC]/15 pb-4">
        <h1 className="font-display text-2xl font-bold text-white">Manage Digital Passes</h1>
        <p className="text-sm text-[#AAB4CC] mt-1">
          Renew validity periods, suspend temporary access, or revoke compromised passes.
        </p>
      </div>

      <input
        type="text"
        aria-label="Search issued passes"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by pass number, student name, enrollment, or bus..."
        className="w-full max-w-md rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white"
      />

      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
            <tr>
              <th className="py-3 px-4 font-medium">Pass Number</th>
              <th className="py-3 px-4 font-medium">Student</th>
              <th className="py-3 px-4 font-medium">Bus & Route</th>
              <th className="py-3 px-4 font-medium">Valid Until</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#AAB4CC]/10">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-[#AAB4CC]">
                  No digital passes issued yet. Approve an application to issue a pass.
                </td>
              </tr>
            ) : (
              filtered.map((pass) => {
                const eff = computeEffectivePassStatus(pass);
                return (
                  <tr key={pass.id}>
                    <td className="py-3 px-4 font-mono-tabular text-[#00E5FF]">
                      {pass.passNumber}
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-white font-medium">{pass.studentName}</p>
                      <p className="font-mono-tabular text-xs text-[#AAB4CC]">
                        {pass.enrollmentNumber}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-[#AAB4CC]">
                      {pass.busNumber} · {pass.routeName}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-white">{pass.validUntil}</td>
                    <td className="py-3 px-4">
                      <StatusText status={eff} />
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      {eff !== 'REVOKED' && (
                        <button
                          type="button"
                          onClick={() => handleAction(pass, 'RENEW')}
                          className="text-xs text-[#22C55E] hover:underline"
                        >
                          Renew +1M
                        </button>
                      )}
                      {eff === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => handleAction(pass, 'SUSPEND')}
                          className="text-xs text-[#F59E0B] hover:underline"
                        >
                          Suspend
                        </button>
                      )}
                      {eff === 'SUSPENDED' && (
                        <button
                          type="button"
                          onClick={() => handleAction(pass, 'ACTIVATE')}
                          className="text-xs text-[#00E5FF] hover:underline"
                        >
                          Reactivate
                        </button>
                      )}
                      {eff !== 'REVOKED' && (
                        <button
                          type="button"
                          onClick={() => setRevokeTarget(pass)}
                          className="text-xs text-[#EF4444] hover:underline"
                        >
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={Boolean(revokeTarget)}
        title="Revoke Digital Bus Pass"
        message={`Permanently revoke pass ${revokeTarget?.passNumber ?? ''}? QR verification will immediately reject boarding.`}
        confirmLabel="Revoke Pass"
        destructive
        onConfirm={() => {
          if (revokeTarget) void handleAction(revokeTarget, 'REVOKED');
        }}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
}

export function AdminReportsView({
  students,
  buses,
  routes,
  applications,
  passes,
}: {
  students: UserAccount[];
  buses: BusRecord[];
  routes: RouteRecord[];
  applications: ApplicationRecord[];
  passes: BusPassRecord[];
}) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const filteredApps = useMemo(() => {
    return applications.filter((a) => {
      if (startDate && a.requestedStartDate < startDate) return false;
      if (endDate && a.requestedStartDate > endDate) return false;
      return true;
    });
  }, [applications, startDate, endDate]);

  const routeUsage = useMemo(() => {
    return routes.map((route) => {
      const bus = buses.find((b) => b.id === route.busId);
      const passCount = passes.filter(
        (p) => p.routeId === route.id && computeEffectivePassStatus(p) === 'ACTIVE',
      ).length;
      const appCount = filteredApps.filter((a) => a.routeId === route.id).length;
      return {
        routeName: route.routeName,
        busNumber: route.busNumber,
        capacity: bus?.capacity ?? 0,
        activePasses: passCount,
        applications: appCount,
      };
    });
  }, [routes, buses, passes, filteredApps]);

  function exportCsv() {
    const csv = buildApplicationsCsv(filteredApps);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ou-cbpms-applications-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#AAB4CC]/15 pb-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Reports & Analytics</h1>
          <p className="text-sm text-[#AAB4CC] mt-1">
            Live database statistics, route utilization, and CSV compliance exports.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#AAB4CC]/25 text-xs font-medium text-white hover:border-[#00E5FF] whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-md no-print">
        <div>
          <label htmlFor="rep-start" className="block text-xs text-[#AAB4CC] mb-1">
            Start Date From
          </label>
          <input
            id="rep-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
          />
        </div>
        <div>
          <label htmlFor="rep-end" className="block text-xs text-[#AAB4CC] mb-1">
            Start Date To
          </label>
          <input
            id="rep-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 print-surface">
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Total Students</p>
          <p className="font-mono-tabular text-xl font-semibold text-white mt-1">
            {students.filter((s) => s.role === 'STUDENT').length}
          </p>
        </div>
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Filtered Applications</p>
          <p className="font-mono-tabular text-xl font-semibold text-white mt-1">
            {filteredApps.length}
          </p>
        </div>
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Active Passes</p>
          <p className="font-mono-tabular text-xl font-semibold text-[#22C55E] mt-1">
            {passes.filter((p) => computeEffectivePassStatus(p) === 'ACTIVE').length}
          </p>
        </div>
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Expired / Revoked</p>
          <p className="font-mono-tabular text-xl font-semibold text-[#F59E0B] mt-1">
            {passes.filter((p) => {
              const s = computeEffectivePassStatus(p);
              return s === 'EXPIRED' || s === 'REVOKED';
            }).length}
          </p>
        </div>
      </div>

      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl overflow-x-auto print-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
            <tr>
              <th className="py-3 px-4 font-medium">Bus</th>
              <th className="py-3 px-4 font-medium">Route</th>
              <th className="py-3 px-4 font-medium text-right">Seat Capacity</th>
              <th className="py-3 px-4 font-medium text-right">Active Passes</th>
              <th className="py-3 px-4 font-medium text-right">Applications</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#AAB4CC]/10">
            {routeUsage.map((row) => (
              <tr key={row.busNumber + row.routeName}>
                <td className="py-3 px-4 font-mono-tabular text-[#00E5FF]">{row.busNumber}</td>
                <td className="py-3 px-4 text-white">{row.routeName}</td>
                <td className="py-3 px-4 font-mono-tabular text-right text-[#AAB4CC]">
                  {row.capacity}
                </td>
                <td className="py-3 px-4 font-mono-tabular text-right text-white">
                  {row.activePasses}
                </td>
                <td className="py-3 px-4 font-mono-tabular text-right text-white">
                  {row.applications}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminSettingsView({
  account,
  settings,
  staff,
  staffRequests = [],
  registeredUsers = [],
  buses = [],
  auditLogs,
  onRefreshAll,
  onNotify,
}: {
  account: UserAccount;
  settings: SystemSettingsRecord;
  staff: StaffMember[];
  staffRequests?: StaffAccessRequestRecord[];
  registeredUsers?: UserAccount[];
  buses?: BusRecord[];
  auditLogs: AuditLogRecord[];
  onRefreshAll: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [monthlyFee, setMonthlyFee] = useState(settings.monthlyFee);
  const [semesterFee, setSemesterFee] = useState(settings.semesterFee);
  const [annualFee, setAnnualFee] = useState(settings.annualFee);
  const [maxUploadSizeMb, setMaxUploadSizeMb] = useState(settings.maxUploadSizeMb);
  const [expiryReminderDays, setExpiryReminderDays] = useState(settings.expiryReminderDays);
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail);
  const [supportPhone, setSupportPhone] = useState(settings.supportPhone);
  const [savingSettings, setSavingSettings] = useState(false);

  const [staffUid, setStaffUid] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffBuses, setStaffBuses] = useState('OU-BUS-01');
  const [savingStaff, setSavingStaff] = useState(false);
  const [requestBusDrafts, setRequestBusDrafts] = useState<Record<string, string>>({});
  const [processingReqUid, setProcessingReqUid] = useState<string | null>(null);

  const pendingStaffRequests = staffRequests.filter((r) => r.status === 'PENDING');

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await updateSystemSettings(
        {
          monthlyFee: Number(monthlyFee),
          semesterFee: Number(semesterFee),
          annualFee: Number(annualFee),
          maxUploadSizeMb: Number(maxUploadSizeMb),
          requiredDocumentTypes: settings.requiredDocumentTypes,
          expiryReminderDays: Number(expiryReminderDays),
          supportEmail: supportEmail.trim(),
          supportPhone: supportPhone.trim(),
          seeded: settings.seeded ?? true,
        },
        account.uid,
        account.email,
      );
      onNotify('success', 'System configuration updated.');
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!staffUid.trim() || !staffEmail.trim() || !staffName.trim()) {
      onNotify('error', 'Provide staff UID, email, and full name.');
      return;
    }
    setSavingStaff(true);
    try {
      const busList = staffBuses
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 10);
      await saveStaffMember(
        {
          uid: staffUid.trim(),
          email: staffEmail.trim(),
          fullName: staffName.trim(),
          assignedBusNumbers: busList,
          isActive: true,
        },
        account.uid,
        account.email,
      );
      onNotify('success', `Staff permissions saved for ${staffName}.`);
      setStaffUid('');
      setStaffEmail('');
      setStaffName('');
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to add staff.');
    } finally {
      setSavingStaff(false);
    }
  }

  async function handleToggleStaffActive(member: StaffMember) {
    try {
      await saveStaffMember(
        {
          uid: member.uid,
          email: member.email,
          fullName: member.fullName,
          assignedBusNumbers: member.assignedBusNumbers,
          isActive: !member.isActive,
        },
        account.uid,
        account.email,
      );
      onNotify(
        'success',
        `${member.fullName} is now ${!member.isActive ? 'active' : 'deactivated'} for staff login & GPS sharing.`,
      );
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update staff status.');
    }
  }

  function handleSelectRegisteredUser(uid: string) {
    const matched = registeredUsers.find((u) => u.uid === uid);
    if (!matched) return;
    setStaffUid(matched.uid);
    setStaffEmail(matched.email);
    setStaffName(matched.fullName);
  }

  function handleEditStaff(member: StaffMember) {
    setStaffUid(member.uid);
    setStaffEmail(member.email);
    setStaffName(member.fullName);
    setStaffBuses(member.assignedBusNumbers.join(', '));
  }

  async function handleApproveRequest(req: StaffAccessRequestRecord) {
    setProcessingReqUid(req.uid);
    try {
      const busCsv = requestBusDrafts[req.uid] ?? req.requestedBusNumber;
      const busList = busCsv.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      const finalBusList = busList.length > 0 ? busList : [req.requestedBusNumber.trim().toUpperCase()];
      await approveStaffAccessRequest(
        req,
        finalBusList,
        account.uid,
        account.email,
      );
      onNotify('success', `Approved ${req.fullName} as staff for ${finalBusList.join(', ')}.`);
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to approve staff request.');
    } finally {
      setProcessingReqUid(null);
    }
  }

  async function handleRejectRequest(req: StaffAccessRequestRecord) {
    setProcessingReqUid(req.uid);
    try {
      await rejectStaffAccessRequest(
        req,
        'Account could not be verified as transportation staff.',
        account.uid,
        account.email,
      );
      onNotify('info', `Rejected staff request for ${req.fullName}.`);
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to reject staff request.');
    } finally {
      setProcessingReqUid(null);
    }
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-[#AAB4CC]/15 pb-4">
        <h1 className="font-display text-2xl font-bold text-white">
          System Settings & Audit Logs
        </h1>
        <p className="text-sm text-[#AAB4CC] mt-1">
          Configure bus pass tariffs, upload limits, authorized transport staff, and review immutable audit history.
        </p>
      </div>

      {/* System Settings Form */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4"
      >
        <h2 className="font-display text-lg font-semibold text-white">Tariffs & Rules</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="set-m" className="block text-xs text-[#AAB4CC] mb-1">
              Monthly Fee (INR)
            </label>
            <input
              id="set-m"
              type="number"
              value={monthlyFee}
              onChange={(e) => setMonthlyFee(Number(e.target.value))}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>
          <div>
            <label htmlFor="set-s" className="block text-xs text-[#AAB4CC] mb-1">
              Semester Fee (INR)
            </label>
            <input
              id="set-s"
              type="number"
              value={semesterFee}
              onChange={(e) => setSemesterFee(Number(e.target.value))}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>
          <div>
            <label htmlFor="set-a" className="block text-xs text-[#AAB4CC] mb-1">
              Annual Fee (INR)
            </label>
            <input
              id="set-a"
              type="number"
              value={annualFee}
              onChange={(e) => setAnnualFee(Number(e.target.value))}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>
          <div>
            <label htmlFor="set-upload" className="block text-xs text-[#AAB4CC] mb-1">
              Max Upload (MB)
            </label>
            <input
              id="set-upload"
              type="number"
              min={1}
              max={20}
              value={maxUploadSizeMb}
              onChange={(e) => setMaxUploadSizeMb(Number(e.target.value))}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>
          <div>
            <label htmlFor="set-rem" className="block text-xs text-[#AAB4CC] mb-1">
              Expiry Reminder (Days)
            </label>
            <input
              id="set-rem"
              type="number"
              min={1}
              max={60}
              value={expiryReminderDays}
              onChange={(e) => setExpiryReminderDays(Number(e.target.value))}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>
          <div>
            <label htmlFor="set-email" className="block text-xs text-[#AAB4CC] mb-1">
              Support Email
            </label>
            <input
              id="set-email"
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="set-phone" className="block text-xs text-[#AAB4CC] mb-1">
              Support Phone
            </label>
            <input
              id="set-phone"
              type="text"
              value={supportPhone}
              onChange={(e) => setSupportPhone(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="px-5 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] disabled:opacity-60"
          >
            {savingSettings ? 'Saving...' : 'Save System Settings'}
          </button>
        </div>
      </form>

      {/* Pending Staff Access Requests */}
      {pendingStaffRequests.length > 0 && (
        <div className="bg-[#10162B] border border-[#00E5FF]/40 rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-white">
              Pending Staff Access Requests ({pendingStaffRequests.length})
            </h2>
            <p className="text-xs text-[#AAB4CC]">
              Approve verified drivers and conductors with one click so they can sign in via Staff Login and share live bus GPS.
            </p>
          </div>
          <div className="space-y-3">
            {pendingStaffRequests.map((req) => (
              <div
                key={req.uid}
                className="bg-[#080B18] border border-[#AAB4CC]/15 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-0.5 text-xs min-w-0">
                  <p className="text-sm font-semibold text-white">{req.fullName}</p>
                  <p className="text-[#AAB4CC] truncate">{req.email}</p>
                  <p className="font-mono-tabular text-[#00E5FF]">Phone: {req.phoneNumber}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="text"
                    aria-label={`Assign buses for ${req.fullName}`}
                    value={requestBusDrafts[req.uid] ?? req.requestedBusNumber}
                    onChange={(e) =>
                      setRequestBusDrafts((prev) => ({ ...prev, [req.uid]: e.target.value }))
                    }
                    placeholder="OU-BUS-01"
                    className="w-40 rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 px-3 py-2 text-xs font-mono-tabular text-white"
                  />
                  <button
                    type="button"
                    disabled={processingReqUid === req.uid}
                    onClick={() => void handleApproveRequest(req)}
                    className="px-3.5 py-2 rounded-lg bg-[#22C55E] text-[#080B18] text-xs font-semibold hover:bg-[#16A34A] disabled:opacity-60"
                  >
                    {processingReqUid === req.uid ? 'Saving...' : 'Approve Staff'}
                  </button>
                  <button
                    type="button"
                    disabled={processingReqUid === req.uid}
                    onClick={() => void handleRejectRequest(req)}
                    className="px-3.5 py-2 rounded-lg border border-[#EF4444]/50 text-[#EF4444] text-xs font-semibold hover:bg-[#EF4444]/10 disabled:opacity-60"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Staff Access Management */}
      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-white">
            Authorize Transportation Staff (GPS Sharing Access)
          </h2>
          <p className="text-xs text-[#AAB4CC]">
            Only authorized staff accounts listed here can sign in via Staff Login and broadcast live bus GPS. Student accounts are strictly read-only.
          </p>
        </div>

        <form onSubmit={handleSaveStaff} className="space-y-4">
          {registeredUsers.length > 0 && (
            <div className="max-w-md space-y-1">
              <label htmlFor="staff-user-picker" className="block text-xs text-[#AAB4CC]">
                Quick-Fill from Signed-In Account (Optional)
              </label>
              <select
                id="staff-user-picker"
                defaultValue=""
                onChange={(e) => handleSelectRegisteredUser(e.target.value)}
                className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-xs text-white focus:border-[#00E5FF]"
              >
                <option value="">Select a registered user to auto-fill...</option>
                {registeredUsers.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.fullName} ({u.email}) — {u.role}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <input
              type="text"
              aria-label="Staff Firebase UID"
              value={staffUid}
              onChange={(e) => setStaffUid(e.target.value)}
              placeholder="Firebase User UID"
              className="rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
            />
            <input
              type="email"
              aria-label="Staff email"
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="staff@orientaluniversity.in"
              className="rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            />
            <input
              type="text"
              aria-label="Staff full name"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Staff Full Name"
              className="rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            />
            <input
              type="text"
              aria-label="Assigned bus numbers"
              value={staffBuses}
              onChange={(e) => setStaffBuses(e.target.value)}
              placeholder="OU-BUS-01, OU-BUS-02"
              className="rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#AAB4CC]">
              {buses.length > 0
                ? `Available buses: ${buses.map((b) => b.busNumber).join(', ')}`
                : 'Comma-separated bus numbers (e.g. OU-BUS-01, OU-BUS-02)'}
            </p>
            <button
              type="submit"
              disabled={savingStaff}
              className="px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] disabled:opacity-60"
            >
              {savingStaff ? 'Saving...' : 'Save Staff Authorization'}
            </button>
          </div>
        </form>

        <div className="overflow-x-auto border-t border-[#AAB4CC]/10 pt-4">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#AAB4CC]/15 text-[#AAB4CC]">
              <tr>
                <th className="py-2 pr-4 font-medium">Staff Member</th>
                <th className="py-2 pr-4 font-medium">Assigned Buses</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#AAB4CC]/10">
              {staff.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-5 text-center text-[#AAB4CC]">
                    No transportation staff authorized yet.
                  </td>
                </tr>
              ) : (
                staff.map((member) => (
                  <tr key={member.uid}>
                    <td className="py-2.5 pr-4">
                      <p className="text-white font-medium">{member.fullName}</p>
                      <p className="text-[#AAB4CC]">{member.email}</p>
                    </td>
                    <td className="py-2.5 pr-4 font-mono-tabular text-[#00E5FF]">
                      {member.assignedBusNumbers.join(', ') || 'None'}
                    </td>
                    <td className="py-2.5 pr-4">
                      <StatusText status={member.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td className="py-2.5 text-right space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleEditStaff(member)}
                        className="text-[#00E5FF] hover:underline"
                      >
                        Edit Buses
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleStaffActive(member)}
                        className="text-[#AAB4CC] hover:text-white hover:underline"
                      >
                        {member.isActive ? 'Deactivate' : 'Reactivate'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Immutable Audit Log */}
      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-lg font-semibold text-white">Audit Trail</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#AAB4CC]/15 text-[#AAB4CC]">
              <tr>
                <th className="py-2.5 pr-4 font-medium">Action</th>
                <th className="py-2.5 pr-4 font-medium">Actor</th>
                <th className="py-2.5 pr-4 font-medium">Entity</th>
                <th className="py-2.5 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#AAB4CC]/10">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-[#AAB4CC]">
                    No audit log entries recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.slice(0, 25).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-4 font-mono-tabular text-[#00E5FF]">{log.action}</td>
                    <td className="py-2.5 pr-4 text-white">{log.actorEmail}</td>
                    <td className="py-2.5 pr-4 font-mono-tabular text-[#AAB4CC]">
                      {log.entityType}
                    </td>
                    <td className="py-2.5 text-[#AAB4CC]">{log.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
