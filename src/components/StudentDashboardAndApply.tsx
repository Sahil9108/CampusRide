import React, { useMemo, useState } from 'react';
import { ArrowRight, Bell, CheckCircle2, CreditCard, FileUp, RotateCcw } from 'lucide-react';
import {
  calculatePassFee,
  computeEffectivePassStatus,
  computeExpiryDate,
  isPassExpiringSoon,
  validateApplicationForm,
} from '../lib/cbpms-logic';
import { resubmitApplication, submitApplication } from '../services/firestore-service';
import type {
  ApplicationRecord,
  BusPassRecord,
  NotificationRecord,
  PassDuration,
  RouteRecord,
  SystemSettingsRecord,
  UserAccount,
} from '../types/cbpms';
import { StatusText } from './StatusText';

export function StudentDashboard({
  account,
  applications,
  passes,
  notifications,
  settings,
  onNavigate,
}: {
  account: UserAccount;
  applications: ApplicationRecord[];
  passes: BusPassRecord[];
  notifications: NotificationRecord[];
  settings: SystemSettingsRecord;
  onNavigate: (view: string) => void;
}) {
  const pendingCount = applications.filter(
    (a) => a.status === 'PENDING' || a.status === 'UNDER_REVIEW' || a.status === 'CORRECTION_REQUIRED',
  ).length;
  const approvedCount = applications.filter((a) => a.status === 'APPROVED').length;
  const rejectedCount = applications.filter((a) => a.status === 'REJECTED').length;

  const activePass = passes.find((p) => computeEffectivePassStatus(p) === 'ACTIVE') ?? passes[0];
  const activeStatus = activePass ? computeEffectivePassStatus(activePass) : null;
  const expiringSoon =
    activePass && activeStatus === 'ACTIVE'
      ? isPassExpiringSoon(activePass.validUntil, settings.expiryReminderDays)
      : false;
  const unreadNotifs = notifications.filter((n) => !n.isRead);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#AAB4CC]/15 pb-5">
        <div>
          <p className="font-mono-tabular text-xs text-[#00E5FF]">
            {account.enrollmentNumber} · {account.course} ({account.semester} Sem)
          </p>
          <h1 className="font-display text-2xl font-bold text-white mt-1">
            Welcome, {account.fullName}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('apply')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#00E5FF] text-[#080B18] text-sm font-semibold hover:bg-[#38EDFF] transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <span>Apply for Bus Pass</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Total Applications</p>
          <p className="font-mono-tabular text-2xl font-semibold text-white mt-1">
            {applications.length}
          </p>
        </div>
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">In Progress</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#F59E0B] mt-1">
            {pendingCount}
          </p>
        </div>
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Approved</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#22C55E] mt-1">
            {approvedCount}
          </p>
        </div>
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-5">
          <p className="text-xs text-[#AAB4CC]">Rejected</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#EF4444] mt-1">
            {rejectedCount}
          </p>
        </div>
      </div>

      {/* Active Pass + Notifications Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">Digital Bus Pass</h2>
            {activeStatus && <StatusText status={activeStatus} />}
          </div>
          {activePass ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm border-t border-[#AAB4CC]/10 pt-4">
                <div>
                  <p className="text-xs text-[#AAB4CC]">Pass Number</p>
                  <p className="font-mono-tabular text-white font-medium mt-0.5">
                    {activePass.passNumber}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#AAB4CC]">Bus & Route</p>
                  <p className="text-[#00E5FF] font-medium mt-0.5">
                    {activePass.busNumber} · {activePass.routeName}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#AAB4CC]">Pickup / Drop</p>
                  <p className="text-white mt-0.5">
                    {activePass.pickupStop} to {activePass.destinationStop}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#AAB4CC]">Validity</p>
                  <p className="font-mono-tabular text-white mt-0.5">
                    {activePass.validFrom} – {activePass.validUntil}
                  </p>
                </div>
              </div>
              {expiringSoon && (
                <p className="text-xs text-[#F59E0B]">
                  Reminder: Your pass expires on {activePass.validUntil}. Contact the transport office for renewal.
                </p>
              )}
              <button
                type="button"
                onClick={() => onNavigate('my-pass')}
                className="px-4 py-2 rounded-lg border border-[#00E5FF]/40 text-sm font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10 transition-colors"
              >
                Open Digital Pass & QR Code
              </button>
            </div>
          ) : (
            <div className="space-y-3 py-4">
              <CreditCard className="w-8 h-8 text-[#AAB4CC]" />
              <p className="text-sm text-[#AAB4CC]">
                No official digital bus pass has been issued yet. Apply for a route and wait for administrator approval.
              </p>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">Recent Alerts</h2>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="text-xs text-[#00E5FF] hover:underline"
            >
              View All ({unreadNotifs.length} unread)
            </button>
          </div>
          {notifications.length === 0 ? (
            <div className="py-6 text-center space-y-2">
              <Bell className="w-6 h-6 text-[#AAB4CC] mx-auto" />
              <p className="text-xs text-[#AAB4CC]">No notifications yet.</p>
            </div>
          ) : (
            <ul className="divide-y divide-[#AAB4CC]/10">
              {notifications.slice(0, 4).map((notif) => (
                <li key={notif.id} className="py-3 space-y-0.5">
                  <p className={`text-sm font-medium ${notif.isRead ? 'text-[#AAB4CC]' : 'text-white'}`}>
                    {notif.title}
                  </p>
                  <p className="text-xs text-[#AAB4CC] line-clamp-2">{notif.message}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Recent Applications */}
      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-white">Recent Applications</h2>
          <button
            type="button"
            onClick={() => onNavigate('applications')}
            className="text-xs text-[#00E5FF] hover:underline"
          >
            Track All Applications
          </button>
        </div>

        {applications.length === 0 ? (
          <p className="text-sm text-[#AAB4CC] py-4">
            You have not submitted any bus pass applications yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Reference</th>
                  <th className="py-2.5 pr-4 font-medium">Route</th>
                  <th className="py-2.5 pr-4 font-medium">Duration</th>
                  <th className="py-2.5 pr-4 font-medium">Start Date</th>
                  <th className="py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#AAB4CC]/10">
                {applications.slice(0, 5).map((app) => (
                  <tr key={app.id}>
                    <td className="py-2.5 pr-4 font-mono-tabular text-white">
                      {app.applicationNumber}
                    </td>
                    <td className="py-2.5 pr-4 text-[#AAB4CC]">{app.routeName}</td>
                    <td className="py-2.5 pr-4 text-xs text-[#AAB4CC]">{app.duration}</td>
                    <td className="py-2.5 pr-4 font-mono-tabular text-[#AAB4CC]">
                      {app.requestedStartDate}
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

export function ApplyPassForm({
  account,
  routes,
  settings,
  initialRouteId,
  editingApplication,
  onCancel,
  onSubmitted,
  onNotify,
}: {
  account: UserAccount;
  routes: RouteRecord[];
  settings: SystemSettingsRecord;
  initialRouteId?: string;
  editingApplication?: ApplicationRecord | null;
  onCancel: () => void;
  onSubmitted: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const activeRoutes = useMemo(() => routes.filter((r) => r.status === 'ACTIVE'), [routes]);
  const defaultRoute =
    activeRoutes.find((r) => r.id === (editingApplication?.routeId || initialRouteId)) ??
    activeRoutes[0];

  const [routeId, setRouteId] = useState(defaultRoute?.id ?? '');
  const selectedRoute = activeRoutes.find((r) => r.id === routeId) ?? defaultRoute;

  const [pickupStop, setPickupStop] = useState(
    editingApplication?.pickupStop || selectedRoute?.stops[0]?.stopName || '',
  );
  const destinationStop =
    selectedRoute?.stops[selectedRoute.stops.length - 1]?.stopName ||
    'Oriental University Campus';
  const [duration, setDuration] = useState<PassDuration>(
    editingApplication?.duration ?? 'SEMESTER',
  );
  const [requestedStartDate, setRequestedStartDate] = useState(
    editingApplication?.requestedStartDate || new Date().toISOString().slice(0, 10),
  );
  const [documentType, setDocumentType] = useState(
    editingApplication?.documentType || settings.requiredDocumentTypes[0] || 'College ID Card',
  );
  const [documentFileName, setDocumentFileName] = useState(
    editingApplication?.documentFileName ?? '',
  );
  const [documentSizeKb, setDocumentSizeKb] = useState<number>(
    editingApplication?.documentSizeKb ?? 0,
  );
  const [showPreview, setShowPreview] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const feeAmount = calculatePassFee(duration, settings);
  const estimatedValidUntil = useMemo(() => {
    try {
      return computeExpiryDate(requestedStartDate, duration);
    } catch {
      return '—';
    }
  }, [requestedStartDate, duration]);

  function handleRouteChange(newRouteId: string) {
    setRouteId(newRouteId);
    const nextRoute = activeRoutes.find((r) => r.id === newRouteId);
    if (nextRoute && nextRoute.stops.length >= 2) {
      setPickupStop(nextRoute.stops[0].stopName);
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocumentFileName(file.name);
    setDocumentSizeKb(Math.max(1, Math.round(file.size / 1024)));
  }

  function handleReset() {
    if (defaultRoute) {
      setRouteId(defaultRoute.id);
      setPickupStop(defaultRoute.stops[0]?.stopName ?? '');
    }
    setDuration('SEMESTER');
    setRequestedStartDate(new Date().toISOString().slice(0, 10));
    setDocumentFileName('');
    setDocumentSizeKb(0);
    setErrors({});
    setShowPreview(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validation = validateApplicationForm({
      route: selectedRoute,
      pickupStop,
      destinationStop,
      requestedStartDate,
      documentType,
      documentFileName,
      documentSizeKb,
      maxUploadSizeMb: settings.maxUploadSizeMb,
    });
    setErrors(validation);
    if (Object.keys(validation).length > 0 || !selectedRoute) return;

    setSubmitting(true);
    try {
      if (editingApplication) {
        await resubmitApplication(editingApplication.id, {
          routeId: selectedRoute.id,
          routeName: selectedRoute.routeName,
          busNumber: selectedRoute.busNumber,
          pickupStop,
          destinationStop,
          duration,
          requestedStartDate,
          feeAmount,
          documentType,
          documentFileName,
          documentSizeKb,
        });
        onNotify('success', `Application ${editingApplication.applicationNumber} resubmitted.`);
      } else {
        const ref = await submitApplication({
          studentUid: account.uid,
          studentName: account.fullName,
          enrollmentNumber: account.enrollmentNumber,
          studentCourse: account.course,
          studentSemester: account.semester,
          routeId: selectedRoute.id,
          routeName: selectedRoute.routeName,
          busNumber: selectedRoute.busNumber,
          pickupStop,
          destinationStop,
          duration,
          requestedStartDate,
          feeAmount,
          documentType,
          documentFileName,
          documentSizeKb,
        });
        onNotify('success', `Application ${ref} submitted for transport review.`);
      }
      await onSubmitted();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to submit application.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!account.isActive && account.role !== 'ADMIN') {
    return (
      <div className="bg-[#10162B] border border-[#EF4444]/35 rounded-xl p-8 text-center space-y-3">
        <h2 className="font-display text-lg font-semibold text-white">Account Temporarily Deactivated</h2>
        <p className="text-sm text-[#AAB4CC]">
          Your student transit account is currently inactive. Contact the Oriental University Transport Office to restore application access.
        </p>
      </div>
    );
  }

  if (activeRoutes.length === 0) {
    return (
      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-8 text-center space-y-3">
        <h2 className="font-display text-lg font-semibold text-white">No Active Routes Available</h2>
        <p className="text-sm text-[#AAB4CC]">
          Ask an administrator to publish active bus routes before applying.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div className="border-b border-[#AAB4CC]/15 pb-4">
        <h1 className="font-display text-2xl font-bold text-white">
          {editingApplication ? `Revise Application ${editingApplication.applicationNumber}` : 'Apply for Digital Bus Pass'}
        </h1>
        <p className="text-sm text-[#AAB4CC] mt-1">
          Applicant: {account.fullName} · {account.enrollmentNumber} · {account.course}
        </p>
      </div>

      {editingApplication?.adminRemarks && (
        <div className="bg-[#10162B] border border-[#F59E0B]/40 rounded-xl p-4 text-sm text-[#F59E0B]">
          Admin Correction Note: {editingApplication.adminRemarks}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 sm:p-8 space-y-6"
        noValidate
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="md:col-span-2">
            <label htmlFor="apply-route" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Bus Route
            </label>
            <select
              id="apply-route"
              value={selectedRoute?.id ?? ''}
              onChange={(e) => handleRouteChange(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white focus:border-[#00E5FF]"
            >
              {activeRoutes.map((route) => (
                <option key={route.id} value={route.id}>
                  {route.busNumber} — {route.routeName}
                </option>
              ))}
            </select>
            {errors.routeId && <p className="text-xs text-[#EF4444] mt-1">{errors.routeId}</p>}
          </div>

          <div>
            <label htmlFor="apply-pickup" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Pickup Stop
            </label>
            <select
              id="apply-pickup"
              value={pickupStop}
              onChange={(e) => setPickupStop(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white focus:border-[#00E5FF]"
            >
              {(selectedRoute?.stops.length && selectedRoute.stops.length > 1
                ? selectedRoute.stops.slice(0, -1)
                : selectedRoute?.stops ?? []
              ).map((s) => (
                <option key={`p-${s.stopOrder}`} value={s.stopName}>
                  {s.stopOrder}. {s.stopName} ({s.departureTime})
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Destination
            </span>
            <div
              aria-label="Destination"
              className="w-full rounded-lg bg-[#080B18]/70 border border-[#AAB4CC]/15 px-3.5 py-2.5 text-sm text-white flex items-center justify-between"
            >
              <span>{destinationStop}</span>
              {selectedRoute?.stops[selectedRoute.stops.length - 1]?.arrivalTime && (
                <span className="font-mono-tabular text-xs text-[#00E5FF]">
                  {selectedRoute.stops[selectedRoute.stops.length - 1].arrivalTime}
                </span>
              )}
            </div>
          </div>

          {errors.stops && (
            <p className="md:col-span-2 text-xs text-[#EF4444]" role="alert">
              {errors.stops}
            </p>
          )}

          <div>
            <label htmlFor="apply-duration" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Pass Duration
            </label>
            <select
              id="apply-duration"
              value={duration}
              onChange={(e) => setDuration(e.target.value as PassDuration)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white focus:border-[#00E5FF]"
            >
              <option value="MONTHLY">Monthly (₹{settings.monthlyFee})</option>
              <option value="SEMESTER">Semester — 6 Months (₹{settings.semesterFee})</option>
              <option value="ANNUAL">Annual — 12 Months (₹{settings.annualFee})</option>
            </select>
          </div>

          <div>
            <label htmlFor="apply-start-date" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Requested Start Date
            </label>
            <input
              id="apply-start-date"
              type="date"
              value={requestedStartDate}
              onChange={(e) => setRequestedStartDate(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm font-mono-tabular text-white focus:border-[#00E5FF]"
            />
            {errors.requestedStartDate && (
              <p className="text-xs text-[#EF4444] mt-1">{errors.requestedStartDate}</p>
            )}
          </div>

          <div>
            <label htmlFor="apply-doc-type" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Supporting Document Type
            </label>
            <select
              id="apply-doc-type"
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white focus:border-[#00E5FF]"
            >
              {settings.requiredDocumentTypes.map((docType) => (
                <option key={docType} value={docType}>
                  {docType}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="apply-doc-file" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Upload Document (PDF / JPG / PNG, max {settings.maxUploadSizeMb} MB)
            </label>
            <label
              htmlFor="apply-doc-file"
              className="flex items-center justify-between gap-2 rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-[#AAB4CC] hover:border-[#00E5FF] cursor-pointer"
            >
              <span className="truncate">
                {documentFileName ? `${documentFileName} (${documentSizeKb} KB)` : 'Choose verification file...'}
              </span>
              <FileUp className="w-4 h-4 text-[#00E5FF] shrink-0" />
            </label>
            <input
              id="apply-doc-file"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={handleFileSelect}
              className="sr-only"
            />
            {errors.documentFile && (
              <p className="text-xs text-[#EF4444] mt-1">{errors.documentFile}</p>
            )}
          </div>
        </div>

        {/* Tariff & Validity Summary */}
        <div className="border-t border-b border-[#AAB4CC]/15 py-4 flex flex-wrap items-center justify-between gap-4 text-sm">
          <div>
            <span className="text-xs text-[#AAB4CC] block">Applicable Fee</span>
            <span className="font-mono-tabular text-lg font-semibold text-white">
              ₹{feeAmount.toLocaleString('en-IN')}
            </span>
          </div>
          <div>
            <span className="text-xs text-[#AAB4CC] block">Estimated Validity</span>
            <span className="font-mono-tabular text-white">
              {requestedStartDate} to {estimatedValidUntil}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="text-xs font-medium text-[#00E5FF] hover:underline"
          >
            {showPreview ? 'Hide Preview' : 'Preview Application'}
          </button>
        </div>

        {showPreview && selectedRoute && (
          <div className="bg-[#080B18] border border-[#AAB4CC]/15 rounded-lg p-4 text-xs space-y-1.5 text-[#AAB4CC]">
            <p className="text-white font-semibold">Application Summary Preview</p>
            <p>
              Student: {account.fullName} ({account.enrollmentNumber}) · {account.course}
            </p>
            <p>
              Route: {selectedRoute.busNumber} — {selectedRoute.routeName}
            </p>
            <p>
              Boarding: {pickupStop} to {destinationStop} · {duration} (₹{feeAmount})
            </p>
            <p>
              Document: {documentType} ({documentFileName || 'Not attached yet'})
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 rounded-lg border border-[#AAB4CC]/25 text-sm text-[#AAB4CC] hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#AAB4CC]/25 text-sm text-[#AAB4CC] hover:text-white transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#00E5FF] text-[#080B18] text-sm font-semibold hover:bg-[#38EDFF] disabled:opacity-60 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submitting ? 'Submitting...' : editingApplication ? 'Resubmit Application' : 'Submit Application'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
