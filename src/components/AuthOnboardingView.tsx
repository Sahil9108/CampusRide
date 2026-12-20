import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  GraduationCap,
  LockKeyhole,
  LogOut,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { validateStudentOnboarding } from '../lib/cbpms-logic';
import {
  createUserAccount,
  fetchOwnStaffAccessRequest,
  resolveUserRole,
  submitStaffAccessRequest,
} from '../services/firestore-service';
import type {
  BusRecord,
  StaffAccessRequestRecord,
  UserAccount,
  UserRole,
} from '../types/cbpms';

interface AuthOnboardingViewProps {
  firebaseUser: User | null;
  effectiveRole: UserRole;
  hasExistingProfile: boolean;
  buses: BusRecord[];
  loginMode: 'STUDENT' | 'STAFF';
  onLoginModeChange: (mode: 'STUDENT' | 'STAFF') => void;
  onGoogleSignIn: (mode: 'STUDENT' | 'STAFF') => Promise<void>;
  onSignOut: () => Promise<void>;
  onContinueAsStudent: () => void;
  onRoleReverified: (nextRole: UserRole) => Promise<void>;
  onProfileCreated: (account: UserAccount) => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

const COURSES = [
  'B.Tech CSE',
  'B.Tech ECE',
  'B.Tech ME',
  'BCA',
  'MCA',
  'MBA',
  'BBA',
  'B.Pharm',
  'B.Sc',
  'LLB',
];

const SEMESTERS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export function AuthOnboardingView({
  firebaseUser,
  effectiveRole,
  hasExistingProfile,
  buses,
  loginMode,
  onLoginModeChange,
  onGoogleSignIn,
  onSignOut,
  onContinueAsStudent,
  onRoleReverified,
  onProfileCreated,
  onNotify,
}: AuthOnboardingViewProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [fullName, setFullName] = useState(firebaseUser?.displayName ?? '');
  const [enrollmentNumber, setEnrollmentNumber] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [course, setCourse] = useState('B.Tech CSE');
  const [semester, setSemester] = useState('5th');
  const [staffIdInput, setStaffIdInput] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Self-service staff access request state (for brand-new drivers/conductors)
  const [staffRequest, setStaffRequest] = useState<StaffAccessRequestRecord | null>(null);
  const [loadingRequest, setLoadingRequest] = useState(false);
  const [reqBusNumber, setReqBusNumber] = useState(buses[0]?.busNumber ?? 'OU-BUS-01');
  const [reqError, setReqError] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);

  useEffect(() => {
    if (firebaseUser?.displayName && !fullName) {
      setFullName(firebaseUser.displayName);
    }
  }, [firebaseUser?.displayName, fullName]);

  useEffect(() => {
    if (buses.length > 0 && !buses.some((b) => b.busNumber === reqBusNumber)) {
      setReqBusNumber(buses[0].busNumber);
    }
  }, [buses, reqBusNumber]);

  useEffect(() => {
    let active = true;
    if (firebaseUser && loginMode === 'STAFF' && effectiveRole === 'STUDENT' && !hasExistingProfile) {
      setLoadingRequest(true);
      void fetchOwnStaffAccessRequest(firebaseUser.uid)
        .then((rec) => {
          if (active) setStaffRequest(rec);
        })
        .finally(() => {
          if (active) setLoadingRequest(false);
        });
    }
    return () => {
      active = false;
    };
  }, [firebaseUser, loginMode, effectiveRole, hasExistingProfile]);

  async function handleSignInClick(mode: 'STUDENT' | 'STAFF') {
    onLoginModeChange(mode);
    setAuthError('');
    setSigningIn(true);
    try {
      await onGoogleSignIn(mode);
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      let msg = err instanceof Error ? err.message : 'Sign-in could not be completed.';
      if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        msg = `Domain "${host}" is not authorized for sign-in yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`;
      } else if (code === 'auth/popup-blocked' || msg.includes('auth/popup-blocked')) {
        msg = 'Sign-in popup was blocked by the browser. Please allow popups for this site and try again.';
      } else if (code === 'auth/popup-closed-by-user' || msg.includes('auth/popup-closed-by-user')) {
        msg = 'Sign-in window was closed before completing authentication.';
      }
      setAuthError(msg);
      onNotify('error', msg);
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSubmitStaffRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !firebaseUser.email) return;

    const cleanName = fullName.trim();
    const cleanPhone = phoneNumber.trim();
    const cleanBus = reqBusNumber.trim() || 'OU-BUS-01';

    if (cleanName.length < 2) {
      setReqError('Enter your full name (at least 2 characters).');
      return;
    }
    if (!/^[+\d][\d\s\-]{6,18}$/.test(cleanPhone)) {
      setReqError('Enter a valid mobile number so the transport admin can verify you.');
      return;
    }

    setReqError('');
    setSubmittingReq(true);
    try {
      const saved = await submitStaffAccessRequest({
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        fullName: cleanName,
        phoneNumber: cleanPhone,
        requestedBusNumber: cleanBus,
      });
      setStaffRequest(saved);
      onNotify('success', 'Staff access request submitted! An administrator will approve it shortly.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit staff access request.';
      setReqError(msg);
      onNotify('error', msg);
    } finally {
      setSubmittingReq(false);
    }
  }

  async function handleCheckApprovalStatus() {
    if (!firebaseUser) return;
    setCheckingStatus(true);
    try {
      const nextRole = await resolveUserRole(firebaseUser.uid, firebaseUser.email);
      if (nextRole === 'STAFF' || nextRole === 'ADMIN') {
        onNotify('success', 'Staff access approved! Completing your setup...');
        await onRoleReverified(nextRole);
        return;
      }
      const latest = await fetchOwnStaffAccessRequest(firebaseUser.uid);
      setStaffRequest(latest);
      if (latest?.status === 'REJECTED') {
        onNotify('error', 'Your staff access request was not approved.');
      } else {
        onNotify('info', 'Still waiting for administrator approval.');
      }
    } catch {
      onNotify('error', 'Unable to check approval status right now.');
    } finally {
      setCheckingStatus(false);
    }
  }

  async function handleOnboardingSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !firebaseUser.email) return;

    const isStaffSetup = effectiveRole === 'STAFF';
    const effectiveEnrollment = isStaffSetup
      ? (staffIdInput.trim() || `STAFF-${firebaseUser.uid.slice(0, 6).toUpperCase()}`)
      : enrollmentNumber;
    const effectiveCourse = isStaffSetup ? 'Transportation Dept' : course;
    const effectiveSemester = isStaffSetup ? 'Staff' : semester;

    const errs = validateStudentOnboarding({
      fullName,
      enrollmentNumber: effectiveEnrollment,
      phoneNumber,
      course: effectiveCourse,
      semester: effectiveSemester,
      termsAccepted,
    });
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      // Always re-verify role from backend (never trust client login mode selector)
      const verifiedRole = await resolveUserRole(firebaseUser.uid, firebaseUser.email);
      const created = await createUserAccount({
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        fullName,
        enrollmentNumber: effectiveEnrollment,
        phoneNumber,
        course: effectiveCourse,
        semester: effectiveSemester,
        role: verifiedRole,
        isActive: true,
        photoUrl: firebaseUser.photoURL ?? '',
        termsAccepted: true,
      });
      onNotify(
        'success',
        verifiedRole === 'STAFF'
          ? 'Transportation staff profile created successfully.'
          : 'Student transit profile created successfully.',
      );
      onProfileCreated(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save profile.';
      setAuthError(msg);
      onNotify('error', msg);
    } finally {
      setSubmitting(false);
    }
  }

  // Unauthenticated: Dual Student & Staff login selector
  if (!firebaseUser) {
    const isStaff = loginMode === 'STAFF';

    return (
      <div className="max-w-2xl mx-auto px-4 py-12 sm:py-16">
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#00E5FF]">
              Oriental University, Indore · Secure Access
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Sign In to CampusRide
            </h1>
            <p className="text-sm text-[#AAB4CC] leading-relaxed">
              Choose your portal below to continue with Google Authentication.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="tablist" aria-label="Login account type">
            <button
              type="button"
              role="tab"
              aria-selected={loginMode === 'STUDENT'}
              onClick={() => {
                onLoginModeChange('STUDENT');
                setAuthError('');
              }}
              className={`text-left rounded-xl p-4 border transition-colors space-y-1.5 ${
                loginMode === 'STUDENT'
                  ? 'border-[#00E5FF] bg-[#151D35]'
                  : 'border-[#AAB4CC]/15 bg-[#080B18]/60 hover:border-[#AAB4CC]/40'
              }`}
            >
              <div className="flex items-center gap-2">
                <GraduationCap className={`w-4 h-4 ${loginMode === 'STUDENT' ? 'text-[#00E5FF]' : 'text-[#AAB4CC]'}`} />
                <span className="font-display text-sm font-semibold text-white">Student Login</span>
              </div>
              <p className="text-xs text-[#AAB4CC] leading-relaxed">
                Apply for digital bus passes and view live bus locations (read-only).
              </p>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={loginMode === 'STAFF'}
              onClick={() => {
                onLoginModeChange('STAFF');
                setAuthError('');
              }}
              className={`text-left rounded-xl p-4 border transition-colors space-y-1.5 ${
                loginMode === 'STAFF'
                  ? 'border-[#00E5FF] bg-[#151D35]'
                  : 'border-[#AAB4CC]/15 bg-[#080B18]/60 hover:border-[#AAB4CC]/40'
              }`}
            >
              <div className="flex items-center gap-2">
                <Radio className={`w-4 h-4 ${loginMode === 'STAFF' ? 'text-[#22C55E]' : 'text-[#AAB4CC]'}`} />
                <span className="font-display text-sm font-semibold text-white">Staff Login</span>
              </div>
              <p className="text-xs text-[#AAB4CC] leading-relaxed">
                Drivers &amp; conductors: request staff access, share live bus GPS, and verify passes.
              </p>
            </button>
          </div>

          <div className="rounded-xl border border-[#AAB4CC]/15 bg-[#080B18]/60 p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-white">
                {isStaff ? 'Transportation Staff Access' : 'Student Portal Access'}
              </h2>
              <p className="text-xs text-[#AAB4CC]">
                {isStaff
                  ? 'New drivers and conductors can submit a quick access request right after signing in. Only approved staff accounts can broadcast bus GPS.'
                  : 'Student IDs can track live buses, apply for passes, and download QR passes. Location sharing is disabled for student accounts.'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleSignInClick(loginMode)}
              disabled={signingIn}
              className="w-full flex items-center justify-center gap-2.5 px-5 py-3 rounded-lg bg-[#00E5FF] text-[#080B18] font-semibold text-sm hover:bg-[#38EDFF] disabled:opacity-60 transition-colors"
            >
              <LockKeyhole className="w-4 h-4" />
              <span>
                {signingIn
                  ? 'Opening Google Sign-In...'
                  : isStaff
                    ? 'Sign In as Staff with Google'
                    : 'Sign In as Student with Google'}
              </span>
            </button>

            {authError && (
              <p className="text-xs text-[#EF4444]" role="alert">
                {authError}
              </p>
            )}
          </div>

          <div className="border-t border-[#AAB4CC]/10 pt-4 flex items-start gap-2.5 text-xs text-[#AAB4CC]">
            <ShieldCheck className="w-4 h-4 text-[#22C55E] shrink-0 mt-0.5" />
            <span>
              Role permissions are verified on the server by Firebase Authentication and Firestore security rules. Student accounts can never share bus GPS locations.
            </span>
          </div>
        </div>
      </div>
    );
  }

  // Case 1: Existing STUDENT account clicked Staff Login -> strictly blocked from staff GPS sharing
  if (loginMode === 'STAFF' && effectiveRole === 'STUDENT' && hasExistingProfile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14">
        <div className="bg-[#10162B] border border-[#EF4444]/40 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-[#EF4444] shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h1 className="font-display text-xl font-bold text-white">
                Student Accounts Cannot Share Location
              </h1>
              <p className="text-sm text-[#AAB4CC] leading-relaxed">
                <span className="text-white font-medium">{firebaseUser.email}</span> is registered as a Student account. Only authorized transportation staff accounts can access GPS broadcasting.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={onContinueAsStudent}
              className="flex-1 px-5 py-2.5 rounded-lg bg-[#00E5FF] text-[#080B18] font-semibold text-sm hover:bg-[#38EDFF] transition-colors"
            >
              Go to Student Portal
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-[#AAB4CC]/25 text-white text-sm font-medium hover:border-[#00E5FF] transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Switch to Staff Account</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case 2: Brand-new driver/conductor clicked Staff Login -> Self-service Staff Account Request flow
  if (loginMode === 'STAFF' && effectiveRole === 'STUDENT' && !hasExistingProfile) {
    if (loadingRequest) {
      return (
        <div className="max-w-xl mx-auto px-4 py-14 text-center text-sm text-[#AAB4CC]">
          Checking staff account status...
        </div>
      );
    }

    if (staffRequest?.status === 'PENDING') {
      return (
        <div className="max-w-xl mx-auto px-4 py-14">
          <div className="bg-[#10162B] border border-[#00E5FF]/35 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3">
              <Clock className="w-6 h-6 text-[#00E5FF] shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h1 className="font-display text-xl font-bold text-white">
                  Staff Request Sent — Awaiting Approval
                </h1>
                <p className="text-sm text-[#AAB4CC] leading-relaxed">
                  Your request for <span className="text-white font-medium">{staffRequest.email}</span> is now visible to the administrator in <strong className="text-white">Admin Portal → Settings &amp; Logs</strong>. Once approved, tap Check Status below to start sharing bus GPS.
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 bg-[#080B18] border border-[#AAB4CC]/15 rounded-lg p-4 text-xs">
              <div>
                <dt className="text-[#AAB4CC]">Name</dt>
                <dd className="text-white font-medium mt-0.5">{staffRequest.fullName}</dd>
              </div>
              <div>
                <dt className="text-[#AAB4CC]">Requested Bus</dt>
                <dd className="font-mono-tabular text-[#00E5FF] mt-0.5">{staffRequest.requestedBusNumber}</dd>
              </div>
              <div>
                <dt className="text-[#AAB4CC]">Mobile</dt>
                <dd className="font-mono-tabular text-white mt-0.5">{staffRequest.phoneNumber}</dd>
              </div>
              <div>
                <dt className="text-[#AAB4CC]">Status</dt>
                <dd className="font-mono-tabular text-[#F59E0B] font-semibold mt-0.5">PENDING</dd>
              </div>
            </dl>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                disabled={checkingStatus}
                onClick={() => void handleCheckApprovalStatus()}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#00E5FF] text-[#080B18] font-semibold text-sm hover:bg-[#38EDFF] disabled:opacity-60 transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${checkingStatus ? 'animate-spin' : ''}`} />
                <span>{checkingStatus ? 'Checking...' : 'Check Approval Status'}</span>
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-[#AAB4CC]/25 text-white text-sm font-medium hover:border-[#00E5FF] transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Switch Account</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <form
          onSubmit={(e) => void handleSubmitStaffRequest(e)}
          className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 sm:p-8 space-y-5"
          noValidate
        >
          <div className="space-y-1.5 border-b border-[#AAB4CC]/10 pb-4">
            <p className="text-xs font-medium text-[#22C55E]">New Staff Account Setup</p>
            <h1 className="font-display text-2xl font-bold text-white">
              Request Transportation Staff Access
            </h1>
            <p className="text-xs text-[#AAB4CC]">
              Signed in as <span className="text-white">{firebaseUser.email}</span>. Submit your details below for one-click admin approval—no User ID copying needed.
            </p>
          </div>

          {staffRequest?.status === 'REJECTED' && (
            <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
              Previous request declined: {staffRequest.adminRemarks || 'Not verified as transportation staff.'} You may update your details and resubmit below.
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label htmlFor="staff-req-name" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                Full Name
              </label>
              <input
                id="staff-req-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Rajesh Choudhary"
                className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white focus:border-[#00E5FF]"
              />
            </div>

            <div>
              <label htmlFor="staff-req-phone" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                Mobile Number
              </label>
              <input
                id="staff-req-phone"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="e.g. 9876543210"
                className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm font-mono-tabular text-white focus:border-[#00E5FF]"
              />
            </div>

            <div>
              <label htmlFor="staff-req-bus" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                Assigned Bus Number
              </label>
              <select
                id="staff-req-bus"
                value={reqBusNumber}
                onChange={(e) => setReqBusNumber(e.target.value)}
                className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm font-mono-tabular text-white focus:border-[#00E5FF]"
              >
                {buses.length > 0 ? (
                  buses.map((b) => (
                    <option key={b.id} value={b.busNumber}>
                      {b.busNumber} · {b.registrationNumber}
                    </option>
                  ))
                ) : (
                  <option value="OU-BUS-01">OU-BUS-01</option>
                )}
              </select>
            </div>
          </div>

          {reqError && (
            <p className="text-xs text-[#EF4444]" role="alert">
              {reqError}
            </p>
          )}

          <button
            type="submit"
            disabled={submittingReq}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#00E5FF] text-[#080B18] font-semibold text-sm hover:bg-[#38EDFF] disabled:opacity-60 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submittingReq ? 'Submitting Request...' : 'Submit Staff Access Request'}</span>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#AAB4CC]/10 text-xs">
            <button
              type="button"
              onClick={onContinueAsStudent}
              className="text-[#AAB4CC] hover:text-white underline underline-offset-4"
            >
              I am a student instead
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="text-[#AAB4CC] hover:text-white underline underline-offset-4"
            >
              Switch Google Account
            </button>
          </div>
        </form>
      </div>
    );
  }

  // First-time Onboarding (Streamlined for verified STAFF, standard for STUDENT)
  const isStaffSetup = effectiveRole === 'STAFF';

  return (
    <div className="max-w-2xl mx-auto px-4 py-12">
      <form
        onSubmit={handleOnboardingSubmit}
        className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 sm:p-8 space-y-6"
        noValidate
      >
        <div className="space-y-1.5 border-b border-[#AAB4CC]/10 pb-4">
          <p className="text-xs font-medium text-[#00E5FF]">
            {isStaffSetup ? 'Verified Staff Account · Complete Setup' : 'Complete Registration'}
          </p>
          <h1 className="font-display text-2xl font-bold text-white">
            {isStaffSetup ? 'Transportation Staff Profile Setup' : 'Student Transit Profile Setup'}
          </h1>
          <p className="text-xs text-[#AAB4CC]">
            Signed in as <span className="text-white">{firebaseUser.email}</span>
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="onboard-name" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Full Name
            </label>
            <input
              id="onboard-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={isStaffSetup ? 'e.g. Rajesh Verma' : 'e.g. Sahil Choudhary'}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white focus:border-[#00E5FF]"
            />
            {fieldErrors.fullName && (
              <p className="text-xs text-[#EF4444] mt-1">{fieldErrors.fullName}</p>
            )}
          </div>

          {isStaffSetup ? (
            <div>
              <label htmlFor="onboard-staff-id" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                Staff / Employee ID (Optional)
              </label>
              <input
                id="onboard-staff-id"
                type="text"
                value={staffIdInput}
                onChange={(e) => setStaffIdInput(e.target.value)}
                placeholder="e.g. STAFF-DRV-01"
                className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm font-mono-tabular text-white uppercase focus:border-[#00E5FF]"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="onboard-enroll" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                Enrollment Number
              </label>
              <input
                id="onboard-enroll"
                type="text"
                value={enrollmentNumber}
                onChange={(e) => setEnrollmentNumber(e.target.value)}
                placeholder="e.g. OU2024CS042"
                className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm font-mono-tabular text-white uppercase focus:border-[#00E5FF]"
              />
              {fieldErrors.enrollmentNumber && (
                <p className="text-xs text-[#EF4444] mt-1">{fieldErrors.enrollmentNumber}</p>
              )}
            </div>
          )}

          <div>
            <label htmlFor="onboard-phone" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
              Mobile Number
            </label>
            <input
              id="onboard-phone"
              type="tel"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="e.g. 9876543210"
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm font-mono-tabular text-white focus:border-[#00E5FF]"
            />
            {fieldErrors.phoneNumber && (
              <p className="text-xs text-[#EF4444] mt-1">{fieldErrors.phoneNumber}</p>
            )}
          </div>

          {!isStaffSetup && (
            <>
              <div>
                <label htmlFor="onboard-course" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                  Academic Course
                </label>
                <select
                  id="onboard-course"
                  value={course}
                  onChange={(e) => setCourse(e.target.value)}
                  className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white focus:border-[#00E5FF]"
                >
                  {COURSES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                {fieldErrors.course && (
                  <p className="text-xs text-[#EF4444] mt-1">{fieldErrors.course}</p>
                )}
              </div>

              <div>
                <label htmlFor="onboard-semester" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                  Current Semester
                </label>
                <select
                  id="onboard-semester"
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white focus:border-[#00E5FF]"
                >
                  {SEMESTERS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>

        <label className="flex items-start gap-3 text-xs text-[#AAB4CC] cursor-pointer">
          <input
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
            className="mt-0.5 rounded border-[#AAB4CC]/30 bg-[#080B18] text-[#00E5FF]"
          />
          <span>
            {isStaffSetup
              ? 'I confirm that I am authorized Oriental University transport staff and will share bus GPS only while operating an assigned route.'
              : 'I confirm that my Oriental University enrollment details are accurate and agree to carry my verified digital bus pass during campus transit.'}
          </span>
        </label>
        {fieldErrors.termsAccepted && (
          <p className="text-xs text-[#EF4444]">{fieldErrors.termsAccepted}</p>
        )}

        {authError && (
          <p className="text-xs text-[#EF4444]" role="alert">
            {authError}
          </p>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-2.5 rounded-lg bg-[#00E5FF] text-[#080B18] font-semibold text-sm hover:bg-[#38EDFF] disabled:opacity-60 transition-colors"
          >
            {submitting ? 'Saving Profile...' : 'Complete Registration'}
          </button>
        </div>
      </form>
    </div>
  );
}
