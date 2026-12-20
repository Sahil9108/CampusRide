import React, { useState } from 'react';
import {
  Check,
  Copy,
  GraduationCap,
  LockKeyhole,
  LogOut,
  Radio,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { validateStudentOnboarding } from '../lib/cbpms-logic';
import { createUserAccount, resolveUserRole } from '../services/firestore-service';
import type { UserAccount, UserRole } from '../types/cbpms';

interface AuthOnboardingViewProps {
  firebaseUser: User | null;
  effectiveRole: UserRole;
  hasExistingProfile: boolean;
  loginMode: 'STUDENT' | 'STAFF';
  onLoginModeChange: (mode: 'STUDENT' | 'STAFF') => void;
  onGoogleSignIn: (mode: 'STUDENT' | 'STAFF') => Promise<void>;
  onSignOut: () => Promise<void>;
  onContinueAsStudent: () => void;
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
  loginMode,
  onLoginModeChange,
  onGoogleSignIn,
  onSignOut,
  onContinueAsStudent,
  onProfileCreated,
  onNotify,
}: AuthOnboardingViewProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);

  const [fullName, setFullName] = useState(firebaseUser?.displayName ?? '');
  const [enrollmentNumber, setEnrollmentNumber] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [course, setCourse] = useState('B.Tech CSE');
  const [semester, setSemester] = useState('5th');
  const [staffIdInput, setStaffIdInput] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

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

  async function handleCopyUid() {
    if (!firebaseUser) return;
    try {
      await navigator.clipboard.writeText(firebaseUser.uid);
      setCopiedUid(true);
      onNotify('success', 'User UID copied. Send it to an administrator to authorize staff access.');
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      onNotify('info', 'Select and copy the UID manually.');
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

          {/* Student vs Staff Selection Cards */}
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
                Authorized drivers &amp; conductors: share live bus GPS and verify QR passes.
              </p>
            </button>
          </div>

          {/* Active Login Action Panel */}
          <div className="rounded-xl border border-[#AAB4CC]/15 bg-[#080B18]/60 p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-white">
                {isStaff ? 'Transportation Staff Access' : 'Student Portal Access'}
              </h2>
              <p className="text-xs text-[#AAB4CC]">
                {isStaff
                  ? 'Only administrator-authorized staff accounts can broadcast bus GPS locations. Student accounts cannot share location.'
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
              Role permissions are verified on the server by Firebase Authentication and Firestore security rules. Selecting Staff Login never grants staff permissions to student accounts.
            </span>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated, picked Staff Login, but backend role is STUDENT (unauthorized for GPS sharing)
  if (loginMode === 'STAFF' && effectiveRole === 'STUDENT') {
    return (
      <div className="max-w-xl mx-auto px-4 py-14">
        <div className="bg-[#10162B] border border-[#EF4444]/40 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-[#EF4444] shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h1 className="font-display text-xl font-bold text-white">
                Staff Access Not Authorized
              </h1>
              <p className="text-sm text-[#AAB4CC] leading-relaxed">
                You signed in as <span className="text-white font-medium">{firebaseUser.email}</span>, which is registered as a student or standard account. Only authorized transportation staff can share live bus GPS locations.
              </p>
            </div>
          </div>

          <div className="bg-[#080B18] border border-[#AAB4CC]/15 rounded-lg p-4 space-y-2">
            <p className="text-xs text-[#AAB4CC]">
              If you are a driver or conductor, share this User ID with a CampusRide administrator so they can authorize you under <strong className="text-white">Admin Portal → Settings &amp; Logs</strong>:
            </p>
            <div className="flex items-center justify-between gap-2 bg-[#10162B] border border-[#AAB4CC]/15 rounded-lg px-3 py-2">
              <code className="font-mono-tabular text-xs text-[#00E5FF] truncate">
                {firebaseUser.uid}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyUid()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-white hover:text-[#00E5FF] shrink-0"
              >
                {copiedUid ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUid ? 'Copied' : 'Copy UID'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={onContinueAsStudent}
              className="flex-1 px-5 py-2.5 rounded-lg bg-[#00E5FF] text-[#080B18] font-semibold text-sm hover:bg-[#38EDFF] transition-colors"
            >
              {hasExistingProfile ? 'Continue to Student Portal' : 'Continue as Student'}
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
