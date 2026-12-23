import React, { useState } from 'react';
import {
  ArrowRight,
  Bus,
  CheckCircle2,
  Mail,
  MapPin,
  Phone,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import heroCampusImg from '../assets/images/hero_campus_transit_1797446826596.webp';
import aboutFleetImg from '../assets/images/about_fleet_hub_1797446827798.webp';
import { submitHelpdeskInquiry } from '../services/firestore-service';
import type { RouteRecord, SystemSettingsRecord } from '../types/cbpms';

interface PublicHomeProps {
  routes: RouteRecord[];
  settings: SystemSettingsRecord;
  isAuthenticated: boolean;
  currentUserUid?: string;
  onNavigate: (view: string) => void;
  onOpenLogin?: (mode: 'STUDENT' | 'STAFF') => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function PublicHome({
  routes,
  settings,
  isAuthenticated,
  currentUserUid,
  onNavigate,
  onOpenLogin,
  onNotify,
}: PublicHomeProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [aboutImgFailed, setAboutImgFailed] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSending, setContactSending] = useState(false);
  const [contactSent, setContactSent] = useState(false);
  const [contactError, setContactError] = useState('');

  const activeRoutes = routes.filter((r) => r.status === 'ACTIVE');

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (contactName.trim().length < 2) {
      setContactError('Enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      setContactError('Enter a valid email address.');
      return;
    }
    if (contactMessage.trim().length < 10) {
      setContactError('Enter a brief message (at least 10 characters).');
      return;
    }
    setContactError('');
    setContactSent(false);
    setContactSending(true);
    try {
      await submitHelpdeskInquiry({
        name: contactName,
        email: contactEmail,
        message: contactMessage,
        userUid: currentUserUid,
      });
      setContactSent(true);
      setContactName('');
      setContactEmail('');
      setContactMessage('');
      onNotify('success', 'Your transport desk inquiry has been saved for admin review.');
    } catch {
      const msg = 'Unable to submit your inquiry right now. Please try again.';
      setContactError(msg);
      onNotify('error', msg);
    } finally {
      setContactSending(false);
    }
  }

  return (
    <div className="space-y-24 pb-20">
      {/* Hero Section */}
      <section className="pt-10 lg:pt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-xs font-medium tracking-wide text-[#00E5FF]">
                Oriental University, Indore · CampusRide Bus Pass Portal
              </p>
              <h1
                className="font-display font-bold tracking-tight text-white text-balance leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.65rem)' }}
              >
                Digital Bus Passes Built for Campus Commutes
              </h1>
              <p className="text-base sm:text-lg text-[#AAB4CC] leading-relaxed max-w-xl">
                Apply online for semester or monthly shuttle passes, inspect verified stop timings across Indore corridors, and carry a QR-verifiable digital pass issued by the transport office.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate(isAuthenticated ? 'apply' : 'auth')}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#00E5FF] text-[#080B18] font-semibold text-sm hover:bg-[#38EDFF] transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Apply for Bus Pass</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('routes')}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg border border-[#AAB4CC]/25 text-white font-medium text-sm hover:border-[#00E5FF]/60 hover:text-[#00E5FF] transition-colors whitespace-nowrap shrink-0"
                >
                  Explore Routes
                </button>
              </div>
              {!isAuthenticated && onOpenLogin && (
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#AAB4CC]">
                  <button
                    type="button"
                    onClick={() => onOpenLogin('STUDENT')}
                    className="hover:text-[#00E5FF] underline underline-offset-4 transition-colors"
                  >
                    Student Login
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenLogin('STAFF')}
                    className="hover:text-[#22C55E] underline underline-offset-4 transition-colors"
                  >
                    Driver / Staff Login (Share Bus GPS)
                  </button>
                </div>
              )}
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-[#AAB4CC]/15 bg-[#10162B] relative">
                {!heroImgFailed ? (
                  <img
                    src={heroCampusImg}
                    alt="Oriental University electric campus shuttle arriving at transit pavilion"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-[#10162B] to-[#151D35]">
                    <Bus className="w-12 h-12 text-[#00E5FF] mb-3" />
                    <p className="font-display text-lg font-semibold text-white">
                      Oriental University Transit Hub
                    </p>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#080B18]/80 via-transparent to-transparent pointer-events-none" />
                <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#AAB4CC]">
                  <span>Indore City Corridors · Sanwer Road Campus</span>
                  <span className="font-mono-tabular text-white">
                    {activeRoutes.length} Active Routes
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Full-width KPI summary strip below hero split */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-b border-[#AAB4CC]/15 py-6">
            <div>
              <p className="text-xs text-[#AAB4CC]">Active City Routes</p>
              <p className="font-mono-tabular text-2xl font-semibold text-white mt-1">
                {activeRoutes.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#AAB4CC]">Monthly Pass Tariff</p>
              <p className="font-mono-tabular text-2xl font-semibold text-white mt-1">
                ₹{settings.monthlyFee.toLocaleString('en-IN')}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#AAB4CC]">Semester Pass Tariff</p>
              <p className="font-mono-tabular text-2xl font-semibold text-white mt-1">
                ₹{settings.semesterFee.toLocaleString('en-IN')}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#AAB4CC]">QR Pass Verification</p>
              <p className="font-mono-tabular text-2xl font-semibold text-[#00E5FF] mt-1">
                Instant Token
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Core Capabilities */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="max-w-2xl space-y-2">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Structured Operations for Students and Fleet Staff
          </h2>
          <p className="text-sm sm:text-base text-[#AAB4CC]">
            Every application, document review, digital pass, and boarding inspection follows an auditable database workflow.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium text-[#00E5FF]">01. End-to-End Application Workflow</p>
              <h3 className="font-display text-xl font-semibold text-white">
                Route Selection, Stop Ordering & Document Verification
              </h3>
              <p className="text-sm text-[#AAB4CC] leading-relaxed max-w-2xl">
                Students choose an active Indore bus corridor, select their boarding stop for Oriental University Campus, attach academic ID documents, and track real-time review remarks—including correction resubmissions—before pass issuance.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-6 text-xs text-[#AAB4CC] border-t border-[#AAB4CC]/10 pt-4">
              <span>Pending & Under Review</span>
              <span aria-hidden="true">·</span>
              <span>Correction Resubmission</span>
              <span aria-hidden="true">·</span>
              <span>Approval & Official Pass ID</span>
            </div>
          </div>

          <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 sm:p-8 space-y-4">
            <QrCode className="w-6 h-6 text-[#00E5FF]" />
            <h3 className="font-display text-xl font-semibold text-white">
              Cryptographic QR Pass Verification
            </h3>
            <p className="text-sm text-[#AAB4CC] leading-relaxed">
              Each approved pass receives a unique pass number and unguessable verification token. Boarding staff validate active, expired, suspended, or revoked status in seconds.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('verify')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#00E5FF] hover:underline"
            >
              <span>Verify a Pass Token</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="max-w-2xl space-y-2">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            How Digital Pass Issuance Works
          </h2>
          <p className="text-sm sm:text-base text-[#AAB4CC]">
            Four transparent steps from student enrollment onboarding to campus shuttle boarding.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              step: '01. Student Onboarding',
              desc: 'Sign in with Google and complete your Oriental University enrollment number, course, and semester profile.',
            },
            {
              step: '02. Route & Stop Selection',
              desc: 'Inspect morning departure times across active corridors and select your boarding stop for Oriental University Campus.',
            },
            {
              step: '03. Transport Review',
              desc: 'Transport administrators review submitted ID documents, add remarks, and approve eligible requests.',
            },
            {
              step: '04. Digital QR Pass',
              desc: 'Download or print your verified digital bus pass with QR verification code and validity tracking.',
            },
          ].map((item) => (
            <div
              key={item.step}
              className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-3"
            >
              <p className="font-display text-sm font-semibold text-[#00E5FF]">{item.step}</p>
              <p className="text-sm text-[#AAB4CC] leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* About & Fleet Section */}
      <section id="about" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 min-h-[260px] bg-[#151D35]">
            {!aboutImgFailed ? (
              <img
                src={aboutFleetImg}
                alt="University bus fleet parked at covered terminal bay"
                referrerPolicy="no-referrer"
                onError={() => setAboutImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center p-8">
                <ShieldCheck className="w-12 h-12 text-[#3B82F6]" />
              </div>
            )}
          </div>
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center space-y-5">
            <p className="text-xs font-medium text-[#8B5CF6]">About CampusRide · Team OSCARCODERS X</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Built for Oriental University, Indore
            </h2>
            <p className="text-sm sm:text-base text-[#AAB4CC] leading-relaxed">
              Engineered by Team OSCARCODERS X to replace paper bus pass registers with role-secured digital workflows, immutable audit logs, and real-time route capacity planning for students, transport staff, and campus administrators.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 text-sm text-white">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                <span>Role-Based Access Control</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                <span>Printable Digital Pass & QR Token</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                <span>Live Fleet & Stop Timetables</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                <span>Exportable CSV Compliance Reports</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Contact Section */}
      <section id="contact" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 space-y-5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Transport Office Helpdesk
            </h2>
            <p className="text-sm text-[#AAB4CC] leading-relaxed">
              Need route stop clarifications, pass renewal assistance, or document correction guidance? Reach the Oriental University Transportation Department directly.
            </p>
            <div className="space-y-3 text-sm text-[#AAB4CC]">
              <div className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-[#00E5FF] shrink-0" />
                <span>Gate No. 1, Sanwer Road, Jakhya, Indore (M.P.)</span>
              </div>
              <div className="flex items-center gap-3">
                <Mail className="w-4 h-4 text-[#00E5FF] shrink-0" />
                <span>{settings.supportEmail}</span>
              </div>
              <div className="flex items-center gap-3">
                <Phone className="w-4 h-4 text-[#00E5FF] shrink-0" />
                <span className="font-mono-tabular">{settings.supportPhone}</span>
              </div>
            </div>
          </div>

          <form
            onSubmit={handleContactSubmit}
            className="lg:col-span-7 bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 sm:p-8 space-y-4"
            noValidate
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="contact-name" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                  Full Name
                </label>
                <input
                  id="contact-name"
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white placeholder-[#AAB4CC]/50 focus:border-[#00E5FF]"
                />
              </div>
              <div>
                <label htmlFor="contact-email" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                  University Email
                </label>
                <input
                  id="contact-email"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="student@orientaluniversity.in"
                  className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white placeholder-[#AAB4CC]/50 focus:border-[#00E5FF]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="contact-message" className="block text-xs font-medium text-[#AAB4CC] mb-1.5">
                Inquiry Message
              </label>
              <textarea
                id="contact-message"
                rows={3}
                value={contactMessage}
                onChange={(e) => setContactMessage(e.target.value)}
                placeholder="Ask about bus stops, pass durations, or document verification..."
                className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3.5 py-2.5 text-sm text-white placeholder-[#AAB4CC]/50 focus:border-[#00E5FF]"
              />
            </div>
            {contactError && (
              <p className="text-xs text-[#EF4444]" role="alert">
                {contactError}
              </p>
            )}
            {contactSent && (
              <p className="text-xs text-[#22C55E]" role="status">
                Inquiry submitted to the transport desk.
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={contactSending}
                className="px-5 py-2.5 rounded-lg bg-[#3B82F6] text-white text-sm font-semibold hover:bg-[#2563EB] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {contactSending ? 'Sending...' : 'Send Inquiry'}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
