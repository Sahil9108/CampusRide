import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bell,
  Bus,
  ClipboardList,
  CreditCard,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  QrCode,
  Radio,
  Route as RouteIcon,
  Settings,
  Square,
  Users,
  User as UserIcon,
  X,
} from 'lucide-react';
import { auth, logOut, signInWithGoogle } from './lib/firebase';
import { canRoleShareBusLocation, DEFAULT_SYSTEM_SETTINGS, resolvePostLoginAction } from './lib/cbpms-logic';
import { useStaffLocationBroadcaster } from './hooks/useStaffLocationBroadcaster';
import type { TelemetrySourceRole } from './types/production';
import { SEED_BUSES, SEED_ROUTES } from './lib/seed-catalog';
import {
  fetchAllApplications,
  fetchAllHelpdeskInquiries,
  fetchAllPasses,
  fetchAllStaffAccessRequests,
  fetchAllStudents,
  fetchAuditLogs,
  fetchBuses,
  fetchNotifications,
  fetchOwnStaffRecord,
  fetchRoutes,
  fetchStaffMembers,
  fetchStudentApplications,
  fetchStudentPasses,
  fetchSystemSettings,
  getUserAccount,
  resolveUserRole,
} from './services/firestore-service';
import type {
  ApplicationRecord,
  AuditLogRecord,
  BusPassRecord,
  BusRecord,
  HelpdeskInquiryRecord,
  NotificationRecord,
  RouteRecord,
  StaffAccessRequestRecord,
  StaffMember,
  SystemSettingsRecord,
  UserAccount,
  UserRole,
} from './types/cbpms';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmModal, ToastBanner, type ToastMessage } from './components/StatusText';
import { PublicHome } from './components/PublicHome';
import { AuthOnboardingView } from './components/AuthOnboardingView';
import { ApplyPassForm, StudentDashboard } from './components/StudentDashboardAndApply';
import {
  ApplicationStatusView,
  MyDigitalPass,
  NotificationsView,
  StudentProfileView,
} from './components/StudentPassAndStatus';

// Lazy-loaded heavy route, admin, compliance, and Google Maps bundles
const RoutesExplorer = lazy(() =>
  import('./components/RoutesExplorer').then((m) => ({ default: m.RoutesExplorer })),
);
const PassVerifyView = lazy(() =>
  import('./components/PassVerifyView').then((m) => ({ default: m.PassVerifyView })),
);
const LiveBusTrackingView = lazy(() =>
  import('./components/LiveBusTracking').then((m) => ({ default: m.LiveBusTrackingView })),
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboardAndApps').then((m) => ({ default: m.AdminDashboard })),
);
const AdminApplications = lazy(() =>
  import('./components/AdminDashboardAndApps').then((m) => ({ default: m.AdminApplications })),
);
const AdminBusesView = lazy(() =>
  import('./components/AdminFleetAndRoutes').then((m) => ({ default: m.AdminBusesView })),
);
const AdminRoutesView = lazy(() =>
  import('./components/AdminFleetAndRoutes').then((m) => ({ default: m.AdminRoutesView })),
);
const AdminPassesView = lazy(() =>
  import('./components/AdminPassesReportsSettings').then((m) => ({ default: m.AdminPassesView })),
);
const AdminReportsView = lazy(() =>
  import('./components/AdminPassesReportsSettings').then((m) => ({ default: m.AdminReportsView })),
);
const AdminSettingsView = lazy(() =>
  import('./components/AdminPassesReportsSettings').then((m) => ({ default: m.AdminSettingsView })),
);
const AdminStudentsView = lazy(() =>
  import('./components/AdminPassesReportsSettings').then((m) => ({ default: m.AdminStudentsView })),
);
const AdminHelpdeskView = lazy(() =>
  import('./components/AdminHelpdeskView').then((m) => ({ default: m.AdminHelpdeskView })),
);
const AdminComplianceAndRoster = lazy(() =>
  import('./components/AdminComplianceAndRoster').then((m) => ({ default: m.AdminComplianceAndRoster })),
);

type ViewKey =
  | 'home'
  | 'routes'
  | 'verify'
  | 'auth'
  | 'student-dashboard'
  | 'student-tracking'
  | 'apply'
  | 'applications'
  | 'my-pass'
  | 'profile'
  | 'notifications'
  | 'staff-verify'
  | 'staff-tracking'
  | 'admin-dashboard'
  | 'admin-tracking'
  | 'admin-applications'
  | 'admin-buses'
  | 'admin-routes'
  | 'admin-passes'
  | 'admin-students'
  | 'admin-reports'
  | 'admin-helpdesk'
  | 'admin-settings';

function getDefaultViewForRole(role: UserRole): ViewKey {
  if (role === 'ADMIN') return 'admin-dashboard';
  if (role === 'STAFF') return 'staff-tracking';
  return 'student-dashboard';
}

export default function App() {
  const [view, setView] = useState<ViewKey>('home');
  const [verifyTokenFromUrl, setVerifyTokenFromUrl] = useState('');
  const [selectedRouteForApply, setSelectedRouteForApply] = useState<string | undefined>(undefined);
  const [editingApp, setEditingApp] = useState<ApplicationRecord | null>(null);

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [effectiveRole, setEffectiveRole] = useState<UserRole>('STUDENT');

  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [buses, setBuses] = useState<BusRecord[]>([]);
  const [settings, setSettings] = useState<SystemSettingsRecord>({ ...DEFAULT_SYSTEM_SETTINGS });
  const [routesLoading, setRoutesLoading] = useState(true);
  const [fleetInDatabase, setFleetInDatabase] = useState(true);

  // Student / User state
  const [studentApps, setStudentApps] = useState<ApplicationRecord[]>([]);
  const [studentPasses, setStudentPasses] = useState<BusPassRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  // Admin state
  const [allStudents, setAllStudents] = useState<UserAccount[]>([]);
  const [allApps, setAllApps] = useState<ApplicationRecord[]>([]);
  const [allPasses, setAllPasses] = useState<BusPassRecord[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [staffRequests, setStaffRequests] = useState<StaffAccessRequestRecord[]>([]);
  const [helpdeskInquiries, setHelpdeskInquiries] = useState<HelpdeskInquiryRecord[]>([]);
  const [ownStaffRecord, setOwnStaffRecord] = useState<StaffMember | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [loginMode, setLoginMode] = useState<'STUDENT' | 'STAFF'>('STUDENT');
  const loginModeRef = React.useRef<'STUDENT' | 'STAFF'>('STUDENT');

  const updateLoginMode = useCallback((mode: 'STUDENT' | 'STAFF') => {
    loginModeRef.current = mode;
    setLoginMode(mode);
  }, []);

  const pushToast = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Root-level persistent GPS broadcaster so tracking never stops when switching views
  const [trackingSourceRole, setTrackingSourceRole] = useState<TelemetrySourceRole>('driver');
  const [trackingSelectedBusId, setTrackingSelectedBusId] = useState<string>('');

  const assignedBusNumbers = useMemo(
    () => ownStaffRecord?.assignedBusNumbers ?? [],
    [ownStaffRecord],
  );

  const eligibleTrackingBuses = useMemo(() => {
    if (effectiveRole === 'ADMIN') return buses;
    const assignedSet: Record<string, boolean> = {};
    for (const num of assignedBusNumbers) {
      assignedSet[num.trim().toUpperCase()] = true;
    }
    return buses.filter((b) => assignedSet[b.busNumber.trim().toUpperCase()]);
  }, [assignedBusNumbers, buses, effectiveRole]);

  useEffect(() => {
    if (!trackingSelectedBusId && eligibleTrackingBuses.length > 0) {
      setTrackingSelectedBusId(eligibleTrackingBuses[0].id);
    } else if (
      trackingSelectedBusId &&
      eligibleTrackingBuses.length > 0 &&
      !eligibleTrackingBuses.some((b) => b.id === trackingSelectedBusId)
    ) {
      setTrackingSelectedBusId(eligibleTrackingBuses[0].id);
    }
  }, [eligibleTrackingBuses, trackingSelectedBusId]);

  const selectedTrackingBus = useMemo(
    () => eligibleTrackingBuses.find((b) => b.id === trackingSelectedBusId) ?? null,
    [eligibleTrackingBuses, trackingSelectedBusId],
  );

  const selectedTrackingRoute = useMemo(() => {
    if (!selectedTrackingBus) return undefined;
    return routes.find(
      (r) => r.busId === selectedTrackingBus.id || r.busNumber === selectedTrackingBus.busNumber,
    );
  }, [routes, selectedTrackingBus]);

  const broadcaster = useStaffLocationBroadcaster({
    account,
    userRole: effectiveRole,
    sourceRole: trackingSourceRole,
    assignedBusNumbers,
    buses,
    routes,
    selectedBus: selectedTrackingBus,
    linkedRoute: selectedTrackingRoute,
    fleetInDatabase,
    onNotify: pushToast,
  });

  useEffect(() => {
    if (broadcaster.activeTripMeta) {
      setTrackingSelectedBusId(broadcaster.activeTripMeta.busId);
      setTrackingSourceRole(broadcaster.activeTripMeta.sourceRole);
    }
  }, [broadcaster.activeTripMeta]);

  const loadPublicCatalog = useCallback(async () => {
    setRoutesLoading(true);
    try {
      const [dbRoutes, dbBuses, dbSettings] = await Promise.all([
        fetchRoutes(),
        fetchBuses(),
        fetchSystemSettings(),
      ]);
      setRoutes(dbRoutes.length > 0 ? dbRoutes : SEED_ROUTES);
      setBuses(dbBuses.length > 0 ? dbBuses : SEED_BUSES);
      setFleetInDatabase(dbBuses.length > 0);
      setSettings(dbSettings);
    } catch {
      setRoutes(SEED_ROUTES);
      setBuses(SEED_BUSES);
      setFleetInDatabase(false);
    } finally {
      setRoutesLoading(false);
    }
  }, []);

  const loadRoleData = useCallback(
    async (userObj: UserAccount, role: UserRole) => {
      try {
        const [myApps, myPasses, myNotifs] = await Promise.all([
          fetchStudentApplications(userObj.uid),
          fetchStudentPasses(userObj.uid),
          fetchNotifications(userObj.uid),
        ]);
        setStudentApps(myApps);
        setStudentPasses(myPasses);
        setNotifications(myNotifs);

        if (role === 'STAFF') {
          const ownStaff = await fetchOwnStaffRecord(userObj.uid);
          setOwnStaffRecord(ownStaff);
        } else {
          setOwnStaffRecord(null);
        }

        if (role === 'ADMIN') {
          const [stus, apps, passes, staffList, staffReqs, logs, inquiries] = await Promise.all([
            fetchAllStudents(),
            fetchAllApplications(),
            fetchAllPasses(),
            fetchStaffMembers(),
            fetchAllStaffAccessRequests(),
            fetchAuditLogs(),
            fetchAllHelpdeskInquiries(),
          ]);
          setAllStudents(stus);
          setAllApps(apps);
          setAllPasses(passes);
          setStaffMembers(staffList);
          setStaffRequests(staffReqs);
          setAuditLogs(logs);
          setHelpdeskInquiries(inquiries);
        }
      } catch (err) {
        console.error('Error loading role data:', err);
      }
    },
    [],
  );

  const refreshAllData = useCallback(async () => {
    await loadPublicCatalog();
    if (account) {
      await loadRoleData(account, effectiveRole);
    }
  }, [account, effectiveRole, loadPublicCatalog, loadRoleData]);

  // URL query shortcuts (?verify=... or ?autostart=1)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyParam = params.get('verify');
    if (verifyParam) {
      setVerifyTokenFromUrl(verifyParam);
      setView('verify');
    } else if (params.get('autostart') === '1') {
      setView('routes');
    }
  }, []);

  useEffect(() => {
    void loadPublicCatalog();
  }, [loadPublicCatalog]);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setAccount(null);
        setEffectiveRole('STUDENT');
        setStudentApps([]);
        setStudentPasses([]);
        setNotifications([]);
        setAllStudents([]);
        setAllApps([]);
        setAllPasses([]);
        setOwnStaffRecord(null);
        setAuthReady(true);
        return;
      }

      try {
        const [profile, role] = await Promise.all([
          getUserAccount(user.uid),
          resolveUserRole(user.uid, user.email),
        ]);
        setEffectiveRole(role);
        setAccount(profile);
        if (profile) {
          await loadRoleData(profile, role);
        }
        setView((curr) => {
          if (curr !== 'auth' && profile) return curr;
          const action = resolvePostLoginAction(loginModeRef.current, role, Boolean(profile));
          if (action === 'STAY_STAFF_UNAUTHORIZED') return 'auth';
          if (action === 'GO_ONBOARDING_STAFF' || action === 'GO_ONBOARDING_STUDENT') return 'auth';
          if (action === 'GO_ADMIN_PORTAL') return 'admin-dashboard';
          if (action === 'GO_STAFF_PORTAL') return 'staff-tracking';
          return 'student-dashboard';
        });
      } catch (err) {
        console.error('Auth state load error:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [loadRoleData]);

  function navigateTo(nextView: string) {
    const target = nextView as ViewKey;
    setMobileMenuOpen(false);
    if (target !== 'apply') {
      setEditingApp(null);
    }

    const requiresAuth =
      target.startsWith('student-') ||
      target === 'apply' ||
      target === 'applications' ||
      target === 'my-pass' ||
      target === 'profile' ||
      target === 'notifications' ||
      target === 'staff-verify' ||
      target === 'staff-tracking' ||
      target.startsWith('admin-');

    if (requiresAuth && (!firebaseUser || !account)) {
      setView('auth');
      return;
    }

    if (target.startsWith('admin-') && effectiveRole !== 'ADMIN') {
      pushToast('error', 'Administrator authorization is required for this section.');
      setView(getDefaultViewForRole(effectiveRole));
      return;
    }

    if ((target === 'staff-verify' || target === 'staff-tracking') && effectiveRole !== 'STAFF' && effectiveRole !== 'ADMIN') {
      pushToast('error', 'Transportation staff authorization is required.');
      setView(getDefaultViewForRole(effectiveRole));
      return;
    }

    setView(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleConfirmLogout() {
    setLogoutModalOpen(false);
    if (broadcaster.tripActive || broadcaster.starting) {
      await broadcaster.stopTrip({ silent: true });
    }
    await logOut();
    setView('home');
    pushToast('info', 'Signed out securely.');
  }

  const isPortalView =
    account &&
    (view.startsWith('student-') ||
      view === 'apply' ||
      view === 'applications' ||
      view === 'my-pass' ||
      view === 'profile' ||
      view === 'notifications' ||
      view === 'staff-verify' ||
      view === 'staff-tracking' ||
      view.startsWith('admin-'));

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const studentNavItems: { view: ViewKey; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
    { view: 'student-dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { view: 'student-tracking', label: 'Live Bus Tracking', Icon: MapPin },
    { view: 'routes', label: 'Bus Routes', Icon: RouteIcon },
    { view: 'apply', label: 'Apply for Pass', Icon: FileCheck2 },
    { view: 'applications', label: 'Application Status', Icon: ClipboardList },
    { view: 'my-pass', label: 'My Digital Pass', Icon: CreditCard },
    { view: 'notifications', label: `Notifications${unreadCount ? ` (${unreadCount})` : ''}`, Icon: Bell },
    { view: 'profile', label: 'My Profile', Icon: UserIcon },
  ];

  const pendingStaffReqCount = staffRequests.filter((r) => r.status === 'PENDING').length;
  const openInquiryCount = helpdeskInquiries.filter((i) => i.status === 'OPEN').length;

  const adminNavItems: { view: ViewKey; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
    { view: 'admin-dashboard', label: 'Admin Dashboard', Icon: LayoutDashboard },
    { view: 'admin-tracking', label: 'Live Fleet Map', Icon: MapPin },
    { view: 'admin-applications', label: 'Applications', Icon: ClipboardList },
    { view: 'admin-passes', label: 'Issued Passes', Icon: CreditCard },
    { view: 'admin-buses', label: 'Manage Buses', Icon: Bus },
    { view: 'admin-routes', label: 'Routes & Stops', Icon: RouteIcon },
    { view: 'admin-students', label: 'Students', Icon: Users },
    {
      view: 'admin-helpdesk',
      label: `Helpdesk Queries${openInquiryCount ? ` (${openInquiryCount})` : ''}`,
      Icon: MessageSquare,
    },
    { view: 'admin-reports', label: 'Reports & CSV', Icon: FileCheck2 },
    {
      view: 'admin-settings',
      label: `Settings & Logs${pendingStaffReqCount ? ` (${pendingStaffReqCount})` : ''}`,
      Icon: Settings,
    },
    { view: 'verify', label: 'Verify QR Pass', Icon: QrCode },
  ];

  const staffNavItems: { view: ViewKey; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
    { view: 'staff-tracking', label: 'Share Bus GPS', Icon: Radio },
    { view: 'staff-verify', label: 'Verify Pass & Fleet', Icon: QrCode },
    { view: 'routes', label: 'Active Routes', Icon: RouteIcon },
    { view: 'profile', label: 'My Profile', Icon: UserIcon },
  ];

  const portalNav =
    effectiveRole === 'ADMIN'
      ? adminNavItems
      : effectiveRole === 'STAFF'
        ? staffNavItems
        : studentNavItems;

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#080B18] text-white bg-circuit-grid flex flex-col">
        {gmpQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm no-print">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        {/* Top Bar (3-zone contract on public pages; clean portal header when signed into workspace) */}
        <header className="sticky top-0 z-40 bg-[#080B18]/90 backdrop-blur-md border-b border-[#AAB4CC]/15 no-print">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
            {/* Zone 1: Single-line Brand Wordmark */}
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="font-display text-lg font-bold tracking-tight text-white hover:text-[#00E5FF] transition-colors whitespace-nowrap shrink-0"
            >
              CampusRide
            </button>

            {/* Zone 2: Clean single-line nav links */}
            <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-6 text-sm font-medium text-[#AAB4CC]">
              <button
                type="button"
                onClick={() => navigateTo('home')}
                className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${view === 'home' ? 'text-white' : ''}`}
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => navigateTo('routes')}
                className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${view === 'routes' ? 'text-white' : ''}`}
              >
                Bus Routes
              </button>
              <button
                type="button"
                onClick={() => navigateTo('verify')}
                className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${view === 'verify' ? 'text-white' : ''}`}
              >
                Verify Pass
              </button>
              <a
                href="#contact"
                onClick={(e) => {
                  if (view !== 'home') {
                    e.preventDefault();
                    setView('home');
                    setTimeout(() => {
                      document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
                    }, 80);
                  }
                }}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Helpdesk
              </a>
            </nav>

            {/* Zone 3: Single Primary Action + Mobile Menu Trigger */}
            <div className="flex items-center gap-3 shrink-0">
              {account ? (
                <button
                  type="button"
                  onClick={() =>
                    navigateTo(
                      isPortalView ? 'home' : getDefaultViewForRole(effectiveRole),
                    )
                  }
                  className="px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] transition-colors whitespace-nowrap shrink-0"
                >
                  {isPortalView
                    ? 'Public Site'
                    : effectiveRole === 'ADMIN'
                      ? 'Admin Portal'
                      : effectiveRole === 'STAFF'
                        ? 'Staff Portal'
                        : 'Student Portal'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigateTo('auth')}
                  className="px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] transition-colors whitespace-nowrap shrink-0"
                >
                  {firebaseUser ? 'Finish Setup' : 'Sign In'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-label={mobileMenuOpen ? 'Close menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                className="md:hidden p-2 rounded-lg border border-[#AAB4CC]/20 text-white hover:border-[#00E5FF]"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div className="md:hidden absolute top-16 inset-x-0 z-50 border-b border-[#AAB4CC]/20 bg-[#10162B] px-4 py-4 space-y-2 shadow-2xl">
              <button
                type="button"
                onClick={() => navigateTo('home')}
                className="block w-full text-left px-3 py-2.5 rounded-lg text-sm text-white hover:bg-[#151D35]"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => navigateTo('routes')}
                className="block w-full text-left px-3 py-2.5 rounded-lg text-sm text-white hover:bg-[#151D35]"
              >
                Bus Routes
              </button>
              <button
                type="button"
                onClick={() => navigateTo('verify')}
                className="block w-full text-left px-3 py-2.5 rounded-lg text-sm text-white hover:bg-[#151D35]"
              >
                Verify Pass
              </button>
              <a
                href="#contact"
                onClick={(e) => {
                  setMobileMenuOpen(false);
                  if (view !== 'home') {
                    e.preventDefault();
                    setView('home');
                    setTimeout(() => {
                      document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
                    }, 80);
                  }
                }}
                className="block w-full text-left px-3 py-2.5 rounded-lg text-sm text-white hover:bg-[#151D35]"
              >
                Helpdesk
              </a>
              {account && (
                <>
                  <div className="border-t border-[#AAB4CC]/15 my-2 pt-2 space-y-1">
                    {portalNav.map((item) => (
                      <button
                        key={item.view}
                        type="button"
                        onClick={() => navigateTo(item.view)}
                        className="flex items-center gap-2.5 w-full text-left px-3 py-2.5 rounded-lg text-sm text-[#AAB4CC] hover:text-white hover:bg-[#151D35]"
                      >
                        <item.Icon className="w-4 h-4 text-[#00E5FF]" />
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setLogoutModalOpen(true);
                    }}
                    className="flex items-center gap-2 w-full text-left px-3 py-2.5 rounded-lg text-sm text-[#EF4444] hover:bg-[#EF4444]/10"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </>
              )}
            </div>
          )}
        </header>

        {/* Persistent Active Trip Bar (stays visible across all tabs & pages until turned off) */}
        {account && canRoleShareBusLocation(effectiveRole) && (broadcaster.tripActive || broadcaster.starting) && (
          <div
            role="status"
            className="bg-[#0B1F1A] border-b border-[#22C55E]/40 text-white px-4 py-2.5 no-print"
          >
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
                <span className="font-semibold text-[#86EFAC] truncate">
                  {broadcaster.starting && !broadcaster.tripActive
                    ? `Starting GPS for ${broadcaster.activeTripMeta?.busNumber ?? selectedTrackingBus?.busNumber ?? 'bus'}...`
                    : `GPS Active · ${broadcaster.activeTripMeta?.busNumber ?? selectedTrackingBus?.busNumber ?? 'Bus'} (${(broadcaster.activeTripMeta?.sourceRole ?? trackingSourceRole) === 'conductor' ? 'Conductor Backup' : 'Driver Primary'})`}
                </span>
                {broadcaster.writesSent > 0 && (
                  <span className="hidden sm:inline font-mono-tabular text-[#AAB4CC]">
                    · {broadcaster.writesSent} updates sent
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    navigateTo(effectiveRole === 'ADMIN' ? 'admin-tracking' : 'staff-tracking')
                  }
                  className="px-3 py-1.5 rounded-md border border-[#22C55E]/40 text-[#86EFAC] font-medium hover:bg-[#22C55E]/15 transition-colors"
                >
                  GPS Controls
                </button>
                <button
                  type="button"
                  disabled={broadcaster.stopping}
                  onClick={() => void broadcaster.stopTrip()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#EF4444] text-white font-semibold hover:bg-[#DC2626] disabled:opacity-60 transition-colors"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>{broadcaster.stopping ? 'Turning off...' : 'Turn Off'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Content */}
        {!authReady ? (
          <main className="flex-1 flex items-center justify-center p-8">
            <p className="text-sm text-[#AAB4CC]">Initializing CampusRide Portal...</p>
          </main>
        ) : isPortalView && account ? (
          <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-1 md:grid-cols-12 gap-8">
            {/* Responsive Portal Sidebar */}
            <aside className="hidden md:flex md:col-span-3 flex-col justify-between bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-4 h-fit sticky top-24 no-print">
              <div className="space-y-4">
                <div className="border-b border-[#AAB4CC]/10 pb-3 px-2">
                  <p className="font-display text-sm font-semibold text-white truncate">
                    {account.fullName}
                  </p>
                  <p className="font-mono-tabular text-xs text-[#00E5FF] mt-0.5">
                    {effectiveRole} · {account.enrollmentNumber}
                  </p>
                </div>

                <nav aria-label="Portal Navigation" className="space-y-1">
                  {portalNav.map((item) => {
                    const active = view === item.view;
                    return (
                      <button
                        key={item.view}
                        type="button"
                        onClick={() => navigateTo(item.view)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#151D35] text-[#00E5FF] border border-[#00E5FF]/30'
                            : 'text-[#AAB4CC] hover:text-white hover:bg-[#151D35]/60'
                        }`}
                      >
                        <item.Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>

                {effectiveRole === 'ADMIN' && (
                  <div className="border-t border-[#AAB4CC]/10 pt-3">
                    <button
                      type="button"
                      onClick={() => navigateTo('student-dashboard')}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs text-[#AAB4CC] hover:text-white hover:bg-[#151D35]/60"
                    >
                      Switch to Student View
                    </button>
                  </div>
                )}
              </div>

              <div className="border-t border-[#AAB4CC]/10 pt-4 mt-6">
                <button
                  type="button"
                  onClick={() => setLogoutModalOpen(true)}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-[#EF4444] hover:bg-[#EF4444]/10 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </aside>

            <main className="md:col-span-9 min-w-0">
              <Suspense
                fallback={
                  <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-8 text-sm text-[#AAB4CC]">
                    Loading module...
                  </div>
                }
              >
              {view === 'student-dashboard' && (
                <StudentDashboard
                  account={account}
                  applications={studentApps}
                  passes={studentPasses}
                  notifications={notifications}
                  settings={settings}
                  onNavigate={navigateTo}
                />
              )}
              {view === 'student-tracking' && (
                <LiveBusTrackingView
                  mode="STUDENT"
                  account={account}
                  userRole={effectiveRole}
                  buses={buses}
                  routes={routes}
                  studentPasses={studentPasses}
                  onNotify={pushToast}
                />
              )}
              {view === 'apply' && (
                <ApplyPassForm
                  account={account}
                  routes={routes}
                  settings={settings}
                  initialRouteId={selectedRouteForApply}
                  editingApplication={editingApp}
                  onCancel={() => navigateTo('student-dashboard')}
                  onSubmitted={async () => {
                    setEditingApp(null);
                    await refreshAllData();
                    setView('applications');
                  }}
                  onNotify={pushToast}
                />
              )}
              {view === 'applications' && (
                <ApplicationStatusView
                  applications={studentApps}
                  onRefresh={refreshAllData}
                  onResubmitClick={(app) => {
                    setEditingApp(app);
                    setView('apply');
                  }}
                  onViewPass={() => navigateTo('my-pass')}
                  onNotify={pushToast}
                />
              )}
              {view === 'my-pass' && <MyDigitalPass passes={studentPasses} />}
              {view === 'profile' && (
                <StudentProfileView
                  account={account}
                  onUpdated={(updated) => setAccount(updated)}
                  onNotify={pushToast}
                />
              )}
              {view === 'notifications' && (
                <NotificationsView
                  notifications={notifications}
                  onRefresh={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              {view === 'staff-verify' && (
                <PassVerifyView
                  initialToken={verifyTokenFromUrl}
                  userRole={effectiveRole}
                  routes={routes}
                  buses={buses}
                />
              )}
              {view === 'staff-tracking' && (
                <LiveBusTrackingView
                  mode="STAFF"
                  account={account}
                  userRole={effectiveRole}
                  buses={buses}
                  routes={routes}
                  staffRecord={ownStaffRecord}
                  fleetInDatabase={fleetInDatabase}
                  broadcaster={broadcaster}
                  selectedBusId={trackingSelectedBusId}
                  onSelectBusId={setTrackingSelectedBusId}
                  sourceRole={trackingSourceRole}
                  onSourceRoleChange={setTrackingSourceRole}
                  onRefreshAll={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              {view === 'admin-dashboard' && (
                <AdminDashboard
                  account={account}
                  students={allStudents}
                  buses={buses}
                  routes={routes}
                  applications={allApps}
                  passes={allPasses}
                  fleetInDatabase={fleetInDatabase}
                  onNavigate={navigateTo}
                  onRefreshAll={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              {view === 'admin-tracking' && (
                <LiveBusTrackingView
                  mode="ADMIN"
                  account={account}
                  userRole={effectiveRole}
                  buses={buses}
                  routes={routes}
                  fleetInDatabase={fleetInDatabase}
                  broadcaster={broadcaster}
                  selectedBusId={trackingSelectedBusId}
                  onSelectBusId={setTrackingSelectedBusId}
                  sourceRole={trackingSourceRole}
                  onSourceRoleChange={setTrackingSourceRole}
                  onRefreshAll={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              {view === 'admin-applications' && (
                <AdminApplications
                  account={account}
                  applications={allApps}
                  passes={allPasses}
                  students={allStudents}
                  onRefreshAll={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              {view === 'admin-buses' && (
                <div className="space-y-10">
                  <AdminBusesView
                    account={account}
                    buses={buses}
                    onRefreshAll={refreshAllData}
                    onNotify={pushToast}
                  />
                  <AdminComplianceAndRoster
                    account={account}
                    buses={buses}
                    onNotify={pushToast}
                  />
                </div>
              )}
              {view === 'admin-routes' && (
                <AdminRoutesView
                  account={account}
                  buses={buses}
                  routes={routes}
                  onRefreshAll={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              {view === 'admin-students' && (
                <AdminStudentsView
                  account={account}
                  students={allStudents}
                  onRefreshAll={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              {view === 'admin-passes' && (
                <AdminPassesView
                  account={account}
                  passes={allPasses}
                  onRefreshAll={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              {view === 'admin-reports' && (
                <AdminReportsView
                  students={allStudents}
                  buses={buses}
                  routes={routes}
                  applications={allApps}
                  passes={allPasses}
                />
              )}
              {view === 'admin-helpdesk' && (
                <AdminHelpdeskView
                  account={account}
                  inquiries={helpdeskInquiries}
                  onRefreshAll={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              {view === 'admin-settings' && (
                <AdminSettingsView
                  account={account}
                  settings={settings}
                  staff={staffMembers}
                  staffRequests={staffRequests}
                  registeredUsers={allStudents}
                  buses={buses}
                  auditLogs={auditLogs}
                  onRefreshAll={refreshAllData}
                  onNotify={pushToast}
                />
              )}
              </Suspense>
            </main>
          </div>
        ) : (
          <main className="flex-1">
            <Suspense
              fallback={
                <div className="max-w-7xl mx-auto px-4 py-12 text-sm text-[#AAB4CC]">
                  Loading view...
                </div>
              }
            >
            {view === 'home' && (
              <PublicHome
                routes={routes}
                settings={settings}
                isAuthenticated={Boolean(account)}
                currentUserUid={firebaseUser?.uid}
                onNavigate={navigateTo}
                onOpenLogin={(mode) => {
                  updateLoginMode(mode);
                  navigateTo('auth');
                }}
                onNotify={pushToast}
              />
            )}
            {view === 'routes' && (
              <RoutesExplorer
                routes={routes}
                loading={routesLoading}
                onApplyRoute={(rId) => {
                  setSelectedRouteForApply(rId);
                  navigateTo('apply');
                }}
              />
            )}
            {view === 'verify' && (
              <PassVerifyView
                initialToken={verifyTokenFromUrl}
                userRole={account ? effectiveRole : undefined}
                routes={routes}
                buses={buses}
              />
            )}
            {view === 'auth' && (
              <AuthOnboardingView
                firebaseUser={firebaseUser}
                effectiveRole={effectiveRole}
                hasExistingProfile={Boolean(account)}
                buses={buses}
                loginMode={loginMode}
                onLoginModeChange={updateLoginMode}
                onGoogleSignIn={async (mode) => {
                  updateLoginMode(mode);
                  await signInWithGoogle();
                }}
                onSignOut={async () => {
                  await logOut();
                  updateLoginMode('STAFF');
                }}
                onContinueAsStudent={() => {
                  updateLoginMode('STUDENT');
                  if (account) {
                    setView('student-dashboard');
                  }
                }}
                onRoleReverified={async (nextRole) => {
                  setEffectiveRole(nextRole);
                  if (account) {
                    await loadRoleData(account, nextRole);
                    setView(getDefaultViewForRole(nextRole));
                  }
                }}
                onProfileCreated={async (created) => {
                  setAccount(created);
                  setEffectiveRole(created.role);
                  await loadRoleData(created, created.role);
                  setView(getDefaultViewForRole(created.role));
                }}
                onNotify={pushToast}
              />
            )}
            </Suspense>
          </main>
        )}

        {/* Quiet Footer */}
        <footer className="border-t border-[#AAB4CC]/15 py-8 mt-auto no-print">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#AAB4CC]">
            <p>
              CampusRide · Oriental University, Indore
            </p>
            <p>Designed & Built by Team OSCARCODERS X</p>
          </div>
        </footer>

        <ToastBanner
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />

        <ConfirmModal
          open={logoutModalOpen}
          title="Sign Out"
          message="Are you sure you want to sign out of CampusRide?"
          confirmLabel="Sign Out"
          destructive
          onConfirm={handleConfirmLogout}
          onCancel={() => setLogoutModalOpen(false)}
        />
      </div>
    </ErrorBoundary>
  );
}
