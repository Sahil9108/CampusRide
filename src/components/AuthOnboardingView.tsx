import React, { useState } from 'react';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import { validateStudentOnboarding } from '../lib/cbpms-logic';
import { createUserAccount, resolveUserRole } from '../services/firestore-service';
import type { UserAccount } from '../types/cbpms';

interface AuthOnboardingViewProps {
  firebaseUser: User | null;
  onGoogleSignIn: () => Promise<void>;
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
  onGoogleSignIn,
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
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  async function handleSignInClick() {
    setAuthError('');
    setSigningIn(true);
    try {
      await onGoogleSignIn();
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

  async function handleOnboardingSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !firebaseUser.email) return;

    const errs = validateStudentOnboarding({
      fullName,
      enrollmentNumber,
      phoneNumber,
      course,
      semester,
      termsAccepted,
    });
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const effectiveRole = await resolveUserRole(firebaseUser.uid, firebaseUser.email);
      const created = await createUserAccount({
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        fullName,
        enrollmentNumber,
        phoneNumber,
        course,
        semester,
        role: effectiveRole,
        isActive: true,
        photoUrl: firebaseUser.photoURL ?? '',
        termsAccepted: true,
      });
      onNotify('success', 'Student transit profile created successfully.');
      onProfileCreated(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save profile.';
      setAuthError(msg);
      onNotify('error', msg);
    } finally {
      setSubmitting(false);
    }
  }

  if (!firebaseUser) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14">
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-8 space-y-6">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#00E5FF]">
              Oriental University, Indore · Secure Access
            </p>
            <h1 className="font-display text-2xl font-bold text-white">
              Sign In to CampusRide
            </h1>
            <p className="text-sm text-[#AAB4CC] leading-relaxed">
              Authenticate with your Google account to register your enrollment number, apply for bus passes, or access administrator and staff tools.
            </p>
          </div>

          <button
            type="button"
            onClick={handleSignInClick}
            disabled={signingIn}
            className="w-full flex items-center justify-center gap-2.5 px-5 py-3 rounded-lg bg-[#00E5FF] text-[#080B18] font-semibold text-sm hover:bg-[#38EDFF] disabled:opacity-60 transition-colors"
          >
            <LockKeyhole className="w-4 h-4" />
            <span>{signingIn ? 'Opening Google Sign-In...' : 'Continue with Google'}</span>
          </button>

          {authError && (
            <p className="text-xs text-[#EF4444]" role="alert">
              {authError}
            </p>
          )}

          <div className="border-t border-[#AAB4CC]/10 pt-4 flex items-start gap-2.5 text-xs text-[#AAB4CC]">
            <ShieldCheck className="w-4 h-4 text-[#22C55E] shrink-0 mt-0.5" />
            <span>
              Protected by Firebase Authentication and role-based Firestore security rules. Passwords are never stored in the application database.
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-12">
      <form
        onSubmit={handleOnboardingSubmit}
        className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 sm:p-8 space-y-6"
        noValidate
      >
        <div className="space-y-1.5 border-b border-[#AAB4CC]/10 pb-4">
          <p className="text-xs font-medium text-[#00E5FF]">Complete Registration</p>
          <h1 className="font-display text-2xl font-bold text-white">
            Student Transit Profile Setup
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
              placeholder="e.g. Sahil Choudhary"
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white focus:border-[#00E5FF]"
            />
            {fieldErrors.fullName && (
              <p className="text-xs text-[#EF4444] mt-1">{fieldErrors.fullName}</p>
            )}
          </div>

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
        </div>

        <label className="flex items-start gap-3 text-xs text-[#AAB4CC] cursor-pointer">
          <input
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
            className="mt-0.5 rounded border-[#AAB4CC]/30 bg-[#080B18] text-[#00E5FF]"
          />
          <span>
            I confirm that my Oriental University enrollment details are accurate and agree to carry my verified digital bus pass during campus transit.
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
