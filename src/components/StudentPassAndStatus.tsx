import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bell,
  Check,
  Download,
  Printer,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { computeEffectivePassStatus, sanitizeImageUrl } from '../lib/cbpms-logic';
import defaultAvatarImg from '../assets/images/default_student_avatar_1797446827978.webp';
import {
  cancelOwnApplication,
  markAllNotificationsRead,
  markNotificationRead,
  updateOwnProfile,
} from '../services/firestore-service';
import type {
  ApplicationRecord,
  BusPassRecord,
  NotificationRecord,
  UserAccount,
} from '../types/cbpms';
import { ConfirmModal, StatusText } from './StatusText';

export function ApplicationStatusView({
  applications,
  onRefresh,
  onResubmitClick,
  onViewPass,
  onNotify,
}: {
  applications: ApplicationRecord[];
  onRefresh: () => Promise<void>;
  onResubmitClick: (app: ApplicationRecord) => void;
  onViewPass: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [cancelTarget, setCancelTarget] = useState<ApplicationRecord | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  async function confirmCancel() {
    if (!cancelTarget) return;
    try {
      await cancelOwnApplication(cancelTarget.id);
      onNotify('info', `Application ${cancelTarget.applicationNumber} cancelled.`);
      setCancelTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to cancel application.');
    }
  }

  const timelineSteps = ['Submitted', 'Under Review', 'Decision', 'Pass Issued'];

  function getStepIndex(app: ApplicationRecord): number {
    if (app.status === 'PENDING') return 0;
    if (app.status === 'UNDER_REVIEW' || app.status === 'CORRECTION_REQUIRED') return 1;
    if (app.status === 'APPROVED') return 3;
    return 2;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 border-b border-[#AAB4CC]/15 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Application Status</h1>
          <p className="text-sm text-[#AAB4CC] mt-1">
            Track submission progress, review remarks, and pass eligibility.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#AAB4CC]/25 text-xs font-medium text-white hover:border-[#00E5FF]/50 transition-colors whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {applications.length === 0 ? (
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-8 text-center text-sm text-[#AAB4CC]">
          No applications submitted yet.
        </div>
      ) : (
        <div className="space-y-4">
          {applications.map((app) => {
            const stepIdx = getStepIndex(app);
            return (
              <article
                key={app.id}
                className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-mono-tabular text-xs text-[#00E5FF]">
                      {app.applicationNumber} · {app.busNumber}
                    </p>
                    <h2 className="font-display text-lg font-semibold text-white">
                      {app.routeName}
                    </h2>
                    <p className="text-xs text-[#AAB4CC]">
                      {app.pickupStop} to {app.destinationStop} · {app.duration} · Start{' '}
                      <span className="font-mono-tabular">{app.requestedStartDate}</span>
                    </p>
                  </div>
                  <StatusText status={app.status} />
                </div>

                {/* Progress Timeline */}
                <div className="grid grid-cols-4 gap-2 pt-2">
                  {timelineSteps.map((label, idx) => {
                    const reached = idx <= stepIdx && app.status !== 'CANCELLED';
                    return (
                      <div key={label} className="space-y-1.5">
                        <div
                          className={`h-1.5 rounded-full ${
                            app.status === 'REJECTED' && idx === 2
                              ? 'bg-[#EF4444]'
                              : reached
                                ? 'bg-[#00E5FF]'
                                : 'bg-[#151D35]'
                          }`}
                        />
                        <p className="text-xs text-[#AAB4CC] truncate">{label}</p>
                      </div>
                    );
                  })}
                </div>

                {app.adminRemarks && (
                  <div className="border-t border-[#AAB4CC]/10 pt-3 text-xs text-[#AAB4CC]">
                    <span className="text-white font-medium">Reviewer Remarks:</span>{' '}
                    {app.adminRemarks}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                  {app.status === 'CORRECTION_REQUIRED' && (
                    <button
                      type="button"
                      onClick={() => onResubmitClick(app)}
                      className="px-4 py-2 rounded-lg bg-[#F59E0B] text-[#080B18] text-xs font-semibold hover:bg-[#FBBF24] transition-colors"
                    >
                      Edit & Resubmit
                    </button>
                  )}
                  {(app.status === 'PENDING' || app.status === 'CORRECTION_REQUIRED') && (
                    <button
                      type="button"
                      onClick={() => setCancelTarget(app)}
                      className="px-4 py-2 rounded-lg border border-[#EF4444]/40 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/10 transition-colors"
                    >
                      Cancel Application
                    </button>
                  )}
                  {app.status === 'APPROVED' && (
                    <button
                      type="button"
                      onClick={onViewPass}
                      className="px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] transition-colors"
                    >
                      View Issued Pass
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(cancelTarget)}
        title="Cancel Bus Pass Application"
        message={`Are you sure you want to cancel application ${cancelTarget?.applicationNumber ?? ''}? This cannot be undone.`}
        confirmLabel="Cancel Application"
        destructive
        onConfirm={confirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}

export function MyDigitalPass({ passes }: { passes: BusPassRecord[] }) {
  const [selectedId, setSelectedId] = useState(passes[0]?.id ?? '');
  const activePass = passes.find((p) => p.id === selectedId) ?? passes[0];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const verifyUrl = activePass
    ? `${window.location.origin}${window.location.pathname}?verify=${encodeURIComponent(activePass.verificationToken)}`
    : '';

  useEffect(() => {
    if (!activePass || !canvasRef.current) return;
    QRCode.toCanvas(
      canvasRef.current,
      verifyUrl,
      {
        width: 144,
        margin: 1,
        color: { dark: '#080B18', light: '#FFFFFF' },
      },
      (err) => {
        if (err) console.error('QR generation error:', err);
      },
    );
  }, [activePass, verifyUrl]);

  if (!activePass) {
    return (
      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-10 text-center space-y-3">
        <ShieldCheck className="w-10 h-10 text-[#AAB4CC] mx-auto" />
        <h1 className="font-display text-xl font-semibold text-white">
          No Officially Issued Pass Found
        </h1>
        <p className="text-sm text-[#AAB4CC] max-w-md mx-auto">
          Digital bus passes appear here only after your application is approved and officially issued by the Oriental University Transport Office.
        </p>
      </div>
    );
  }

  const effectiveStatus = computeEffectivePassStatus(activePass);

  function handleDownloadQr() {
    if (!canvasRef.current || !activePass) return;
    const link = document.createElement('a');
    link.download = `${activePass.passNumber}-qr.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#AAB4CC]/15 pb-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">My Digital Bus Pass</h1>
          <p className="text-sm text-[#AAB4CC] mt-1">
            Official transit credential issued by Oriental University, Indore.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {passes.length > 1 && (
            <select
              aria-label="Select issued pass"
              value={activePass.id}
              onChange={(e) => setSelectedId(e.target.value)}
              className="rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 px-3 py-2 text-xs text-white"
            >
              {passes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.passNumber}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={handleDownloadQr}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#AAB4CC]/25 text-xs font-medium text-white hover:border-[#00E5FF] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download QR</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / Save PDF</span>
          </button>
        </div>
      </div>

      {/* Digital Pass Card */}
      <div className="max-w-2xl bg-[#10162B] border border-[#00E5FF]/35 rounded-2xl p-6 sm:p-8 space-y-6 print-surface">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#AAB4CC]/15 pb-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-[#00E5FF]">
              ORIENTAL UNIVERSITY, INDORE
            </p>
            <h2 className="font-display text-xl font-bold text-white mt-0.5">
              CampusRide Digital Bus Pass
            </h2>
          </div>
          <StatusText status={effectiveStatus} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
          <div className="sm:col-span-3 flex flex-col items-center">
            <div className="w-24 h-24 rounded-xl overflow-hidden border border-[#AAB4CC]/25 bg-[#151D35]">
              {!avatarFailed ? (
                <img
                  src={sanitizeImageUrl(activePass.studentPhotoUrl) || defaultAvatarImg}
                  alt={activePass.studentName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center font-display text-xl font-bold text-[#00E5FF]">
                  {activePass.studentName.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
          </div>

          <div className="sm:col-span-6 grid grid-cols-2 gap-3 text-sm">
            <div className="col-span-2">
              <p className="text-xs text-[#AAB4CC]">Student Name</p>
              <p className="font-display text-base font-semibold text-white">
                {activePass.studentName}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#AAB4CC]">Enrollment No.</p>
              <p className="font-mono-tabular text-white">{activePass.enrollmentNumber}</p>
            </div>
            <div>
              <p className="text-xs text-[#AAB4CC]">Pass Number</p>
              <p className="font-mono-tabular text-[#00E5FF]">{activePass.passNumber}</p>
            </div>
            <div>
              <p className="text-xs text-[#AAB4CC]">Assigned Bus</p>
              <p className="font-mono-tabular text-white">{activePass.busNumber}</p>
            </div>
            <div>
              <p className="text-xs text-[#AAB4CC]">Issue Date</p>
              <p className="font-mono-tabular text-white">{activePass.issueDate}</p>
            </div>
          </div>

          <div className="sm:col-span-3 flex flex-col items-center justify-center bg-white rounded-xl p-2.5">
            <canvas ref={canvasRef} aria-label="Digital Bus Pass QR Code" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-[#AAB4CC]/15 pt-4 text-sm">
          <div>
            <p className="text-xs text-[#AAB4CC]">Corridor</p>
            <p className="text-white font-medium mt-0.5">{activePass.routeName}</p>
          </div>
          <div>
            <p className="text-xs text-[#AAB4CC]">Boarding Stops</p>
            <p className="text-white mt-0.5">
              {activePass.pickupStop} to {activePass.destinationStop}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#AAB4CC]">Valid Period</p>
            <p className="font-mono-tabular text-[#22C55E] mt-0.5">
              {activePass.validFrom} – {activePass.validUntil}
            </p>
          </div>
        </div>

        <p className="font-mono-tabular text-[11px] text-[#AAB4CC] break-all border-t border-[#AAB4CC]/10 pt-3">
          Verification Token: {activePass.verificationToken}
        </p>
      </div>
    </div>
  );
}

export function StudentProfileView({
  account,
  onUpdated,
  onNotify,
}: {
  account: UserAccount;
  onUpdated: (updated: UserAccount) => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [fullName, setFullName] = useState(account.fullName);
  const [phoneNumber, setPhoneNumber] = useState(account.phoneNumber);
  const [course, setCourse] = useState(account.course);
  const [semester, setSemester] = useState(account.semester);
  const [photoUrl, setPhotoUrl] = useState(account.photoUrl ?? '');
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (fullName.trim().length < 2 || phoneNumber.trim().length < 7) {
      onNotify('error', 'Provide a valid full name and phone number.');
      return;
    }
    const cleanPhotoUrl = photoUrl.trim() ? sanitizeImageUrl(photoUrl) : '';
    if (photoUrl.trim() && (!cleanPhotoUrl || !cleanPhotoUrl.startsWith('http'))) {
      onNotify('error', 'Profile photo URL must start with https:// or http://.');
      return;
    }
    setSaving(true);
    try {
      await updateOwnProfile(account.uid, {
        fullName,
        phoneNumber,
        course,
        semester,
        photoUrl: cleanPhotoUrl,
      });
      onUpdated({
        ...account,
        fullName: fullName.trim(),
        phoneNumber: phoneNumber.trim(),
        course: course.trim(),
        semester: semester.trim(),
        photoUrl: cleanPhotoUrl,
      });
      onNotify('success', 'Profile information updated.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div className="border-b border-[#AAB4CC]/15 pb-4">
        <h1 className="font-display text-2xl font-bold text-white">My Profile</h1>
        <p className="text-sm text-[#AAB4CC] mt-1">
          Enrollment number ({account.enrollmentNumber}) and email ({account.email}) are locked to your verified student record.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-name" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Full Name
            </label>
            <input
              id="prof-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="prof-phone" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Phone Number
            </label>
            <input
              id="prof-phone"
              type="tel"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm font-mono-tabular text-white"
            />
          </div>
          <div>
            <label htmlFor="prof-course" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Course
            </label>
            <input
              id="prof-course"
              type="text"
              value={course}
              onChange={(e) => setCourse(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="prof-sem" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Semester
            </label>
            <input
              id="prof-sem"
              type="text"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="prof-photo" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Profile Photo URL (Optional)
            </label>
            <input
              id="prof-photo"
              type="url"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              setFullName(account.fullName);
              setPhoneNumber(account.phoneNumber);
              setCourse(account.course);
              setSemester(account.semester);
              setPhotoUrl(account.photoUrl ?? '');
            }}
            className="px-4 py-2 rounded-lg border border-[#AAB4CC]/25 text-sm text-[#AAB4CC] hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-sm font-semibold hover:bg-[#38EDFF] disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function NotificationsView({
  notifications,
  onRefresh,
  onNotify,
}: {
  notifications: NotificationRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  async function handleReadOne(id: string) {
    try {
      await markNotificationRead(id);
      await onRefresh();
    } catch {
      onNotify('error', 'Failed to mark notification as read.');
    }
  }

  async function handleReadAll() {
    try {
      await markAllNotificationsRead(notifications);
      onNotify('success', 'All notifications marked as read.');
      await onRefresh();
    } catch {
      onNotify('error', 'Failed to update notifications.');
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between gap-4 border-b border-[#AAB4CC]/15 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Notifications</h1>
          <p className="text-sm text-[#AAB4CC] mt-1">
            Application review alerts, pass issuance confirmations, and expiry reminders.
          </p>
        </div>
        {notifications.some((n) => !n.isRead) && (
          <button
            type="button"
            onClick={handleReadAll}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#00E5FF]/40 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10 whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Mark All Read</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-10 text-center space-y-2">
          <Bell className="w-8 h-8 text-[#AAB4CC] mx-auto" />
          <p className="text-sm text-[#AAB4CC]">You are all caught up.</p>
        </div>
      ) : (
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl divide-y divide-[#AAB4CC]/10">
          {notifications.map((notif) => (
            <div
              key={notif.id}
              className="p-5 flex items-start justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-[#AAB4CC]">
                  <span className="font-mono-tabular">{notif.notificationType}</span>
                  <span aria-hidden="true">·</span>
                  <span>{notif.isRead ? 'Read' : 'Unread'}</span>
                </div>
                <p className={`text-sm font-semibold ${notif.isRead ? 'text-[#AAB4CC]' : 'text-white'}`}>
                  {notif.title}
                </p>
                <p className="text-sm text-[#AAB4CC]">{notif.message}</p>
              </div>
              {!notif.isRead && (
                <button
                  type="button"
                  onClick={() => handleReadOne(notif.id)}
                  className="px-3 py-1.5 rounded-lg border border-[#AAB4CC]/25 text-xs text-white hover:border-[#00E5FF] whitespace-nowrap shrink-0"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
