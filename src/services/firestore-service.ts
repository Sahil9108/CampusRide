import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEFAULT_SYSTEM_SETTINGS,
  computeExpiryDate,
  extendExpiryDate,
  generateReferenceCode,
  generateSecureToken,
  getInitials,
  maskEnrollment,
} from '../lib/cbpms-logic';
import { SEED_BUSES, SEED_ROUTES } from '../lib/seed-catalog';
import type {
  ApplicationRecord,
  ApplicationStatus,
  AuditLogRecord,
  BusLocationRecord,
  BusPassRecord,
  BusRecord,
  HelpdeskInquiryRecord,
  HelpdeskInquiryStatus,
  NotificationRecord,
  NotificationType,
  PassDuration,
  PassStatus,
  PassVerificationRecord,
  RouteRecord,
  StaffAccessRequestRecord,
  StaffMember,
  SystemSettingsRecord,
  UserAccount,
  UserRole,
} from '../types/cbpms';

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

const BOOTSTRAPPED_ADMIN_EMAILS = [
  'sahilchoudhary81094@gmail.com',
  'kunalsinghmirdha6@gmail.com',
];

export async function resolveUserRole(uid: string, email?: string | null): Promise<UserRole> {
  if (email && BOOTSTRAPPED_ADMIN_EMAILS.includes(email.toLowerCase())) {
    return 'ADMIN';
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', uid));
    if (adminSnap.exists()) return 'ADMIN';
  } catch {
    // Non-admins may not have admin marker
  }
  try {
    const staffSnap = await getDoc(doc(db, 'staff', uid));
    if (staffSnap.exists() && staffSnap.data().isActive === true) return 'STAFF';
  } catch {
    // Non-staff
  }
  return 'STUDENT';
}

export async function getUserAccount(uid: string): Promise<UserAccount | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserAccount;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createUserAccount(
  profile: Omit<UserAccount, 'createdAt' | 'updatedAt'>,
): Promise<UserAccount> {
  const path = `users/${profile.uid}`;
  try {
    const payload = {
      uid: profile.uid,
      email: profile.email,
      fullName: profile.fullName.trim(),
      enrollmentNumber: profile.enrollmentNumber.trim().toUpperCase(),
      phoneNumber: profile.phoneNumber.trim(),
      course: profile.course.trim(),
      semester: profile.semester.trim(),
      role: profile.role,
      isActive: true,
      photoUrl: profile.photoUrl ?? '',
      termsAccepted: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'users', profile.uid), payload);
    await createNotification(
      profile.uid,
      'Account Registered',
      `Welcome to CampusRide at Oriental University, ${payload.fullName}. Your profile (${payload.enrollmentNumber}) is ready.`,
      'REGISTRATION',
    );
    return { ...payload, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOwnProfile(
  uid: string,
  updates: Pick<UserAccount, 'fullName' | 'phoneNumber' | 'course' | 'semester' | 'photoUrl'>,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      fullName: updates.fullName.trim(),
      phoneNumber: updates.phoneNumber.trim(),
      course: updates.course.trim(),
      semester: updates.semester.trim(),
      photoUrl: updates.photoUrl ?? '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchSystemSettings(): Promise<SystemSettingsRecord> {
  const path = 'settings/public_config';
  try {
    const snap = await getDoc(doc(db, 'settings', 'public_config'));
    if (!snap.exists()) {
      return { ...DEFAULT_SYSTEM_SETTINGS };
    }
    return snap.data() as SystemSettingsRecord;
  } catch {
    return { ...DEFAULT_SYSTEM_SETTINGS };
  }
}

export async function updateSystemSettings(
  settings: Omit<SystemSettingsRecord, 'updatedAt'>,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const path = 'settings/public_config';
  try {
    await setDoc(doc(db, 'settings', 'public_config'), {
      ...settings,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(actorUid, actorEmail, 'UPDATE_SETTINGS', 'SystemSettings', 'public_config', 'Updated system fees, upload limits, and support details.');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchBuses(): Promise<BusRecord[]> {
  const path = 'buses';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as BusRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getBusFromDatabase(busId: string): Promise<BusRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'buses', busId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as BusRecord;
  } catch {
    return null;
  }
}

export async function fetchRoutes(): Promise<RouteRecord[]> {
  const path = 'routes';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as RouteRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function seedSampleFleetAndRoutes(actorUid: string, actorEmail: string): Promise<void> {
  try {
    const existingBusSnaps = await Promise.all(
      SEED_BUSES.map((bus) => getDoc(doc(db, 'buses', bus.id))),
    );
    const busBatch = writeBatch(db);
    let busWrites = 0;
    SEED_BUSES.forEach((bus, idx) => {
      if (!existingBusSnaps[idx].exists()) {
        busBatch.set(doc(db, 'buses', bus.id), {
          busNumber: bus.busNumber.trim().toUpperCase(),
          registrationNumber: bus.registrationNumber.trim().toUpperCase(),
          capacity: bus.capacity,
          driverName: bus.driverName,
          status: bus.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        busWrites += 1;
      }
    });
    if (busWrites > 0) {
      await busBatch.commit();
    }

    const existingRouteSnaps = await Promise.all(
      SEED_ROUTES.map((route) => getDoc(doc(db, 'routes', route.id))),
    );
    const routeBatch = writeBatch(db);
    SEED_ROUTES.forEach((route, idx) => {
      if (!existingRouteSnaps[idx].exists()) {
        routeBatch.set(doc(db, 'routes', route.id), {
          routeName: route.routeName,
          busId: route.busId,
          busNumber: route.busNumber.trim().toUpperCase(),
          startLocation: route.startLocation,
          destination: route.destination,
          status: route.status,
          stops: route.stops,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    routeBatch.set(doc(db, 'settings', 'public_config'), {
      ...DEFAULT_SYSTEM_SETTINGS,
      seeded: true,
      updatedAt: serverTimestamp(),
    });
    await routeBatch.commit();

    await writeAuditLog(
      actorUid,
      actorEmail,
      'SEED_FLEET',
      'SystemSettings',
      'public_config',
      'Initialized Oriental University Indore sample fleet buses, routes, and default settings.',
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'routes');
  }
}

export async function saveBus(
  bus: Omit<BusRecord, 'id' | 'createdAt' | 'updatedAt'>,
  actorUid: string,
  actorEmail: string,
  existingId?: string,
): Promise<void> {
  const busId = existingId || makeDocId('bus');
  const path = `buses/${busId}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'buses', busId), {
        busNumber: bus.busNumber.trim().toUpperCase(),
        registrationNumber: bus.registrationNumber.trim().toUpperCase(),
        capacity: Number(bus.capacity),
        driverName: bus.driverName.trim(),
        status: bus.status,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(actorUid, actorEmail, 'UPDATE_BUS', 'Bus', busId, `Updated bus ${bus.busNumber.trim().toUpperCase()}`);
    } else {
      await setDoc(doc(db, 'buses', busId), {
        busNumber: bus.busNumber.trim().toUpperCase(),
        registrationNumber: bus.registrationNumber.trim().toUpperCase(),
        capacity: Number(bus.capacity),
        driverName: bus.driverName.trim(),
        status: bus.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(actorUid, actorEmail, 'CREATE_BUS', 'Bus', busId, `Created bus ${bus.busNumber.trim().toUpperCase()}`);
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function saveRoute(
  route: Omit<RouteRecord, 'id' | 'createdAt' | 'updatedAt'>,
  actorUid: string,
  actorEmail: string,
  existingId?: string,
): Promise<void> {
  const routeId = existingId || makeDocId('route');
  const path = `routes/${routeId}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'routes', routeId), {
        routeName: route.routeName.trim(),
        busId: route.busId,
        busNumber: route.busNumber,
        startLocation: route.startLocation.trim(),
        destination: route.destination.trim(),
        status: route.status,
        stops: route.stops,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(actorUid, actorEmail, 'UPDATE_ROUTE', 'Route', routeId, `Updated route ${route.routeName}`);
    } else {
      await setDoc(doc(db, 'routes', routeId), {
        routeName: route.routeName.trim(),
        busId: route.busId,
        busNumber: route.busNumber,
        startLocation: route.startLocation.trim(),
        destination: route.destination.trim(),
        status: route.status,
        stops: route.stops,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(actorUid, actorEmail, 'CREATE_ROUTE', 'Route', routeId, `Created route ${route.routeName}`);
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function submitApplication(
  input: Omit<
    ApplicationRecord,
    'id' | 'applicationNumber' | 'status' | 'submittedAt' | 'updatedAt'
  >,
): Promise<string> {
  const appId = makeDocId('app');
  const path = `applications/${appId}`;
  const applicationNumber = generateReferenceCode('APP');
  try {
    await setDoc(doc(db, 'applications', appId), {
      applicationNumber,
      studentUid: input.studentUid,
      studentName: input.studentName,
      enrollmentNumber: input.enrollmentNumber,
      studentCourse: input.studentCourse,
      studentSemester: input.studentSemester,
      routeId: input.routeId,
      routeName: input.routeName,
      busNumber: input.busNumber,
      pickupStop: input.pickupStop,
      destinationStop: input.destinationStop,
      duration: input.duration,
      requestedStartDate: input.requestedStartDate,
      feeAmount: input.feeAmount,
      documentType: input.documentType,
      documentFileName: input.documentFileName,
      documentSizeKb: input.documentSizeKb,
      status: 'PENDING',
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await createNotification(
      input.studentUid,
      'Application Submitted',
      `Your application ${applicationNumber} for ${input.routeName} has been submitted for review.`,
      'APPLICATION_SUBMITTED',
    );
    return applicationNumber;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resubmitApplication(
  appId: string,
  updates: Pick<
    ApplicationRecord,
    | 'routeId'
    | 'routeName'
    | 'busNumber'
    | 'pickupStop'
    | 'destinationStop'
    | 'duration'
    | 'requestedStartDate'
    | 'feeAmount'
    | 'documentType'
    | 'documentFileName'
    | 'documentSizeKb'
  >,
): Promise<void> {
  const path = `applications/${appId}`;
  try {
    await updateDoc(doc(db, 'applications', appId), {
      ...updates,
      status: 'PENDING',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelOwnApplication(appId: string): Promise<void> {
  const path = `applications/${appId}`;
  try {
    await updateDoc(doc(db, 'applications', appId), {
      status: 'CANCELLED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchStudentApplications(studentUid: string): Promise<ApplicationRecord[]> {
  const path = 'applications';
  try {
    const q = query(collection(db, path), where('studentUid', '==', studentUid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as ApplicationRecord)
      .sort((a, b) => String(b.applicationNumber).localeCompare(String(a.applicationNumber)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllApplications(): Promise<ApplicationRecord[]> {
  const path = 'applications';
  try {
    const q = query(collection(db, path), orderBy('submittedAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ApplicationRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function reviewApplication(
  application: ApplicationRecord,
  nextStatus: Extract<ApplicationStatus, 'UNDER_REVIEW' | 'CORRECTION_REQUIRED' | 'APPROVED' | 'REJECTED'>,
  remarks: string,
  reviewerUid: string,
  reviewerEmail: string,
): Promise<void> {
  const path = `applications/${application.id}`;
  try {
    await updateDoc(doc(db, 'applications', application.id), {
      status: nextStatus,
      adminRemarks: remarks.trim(),
      reviewedByUid: reviewerUid,
      reviewedByEmail: reviewerEmail,
      reviewedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });

    const notifMap: Record<typeof nextStatus, { title: string; type: NotificationType; body: string }> = {
      UNDER_REVIEW: {
        title: 'Application Under Review',
        type: 'UNDER_REVIEW',
        body: `Application ${application.applicationNumber} is now being reviewed by the transport office.`,
      },
      CORRECTION_REQUIRED: {
        title: 'Correction Required',
        type: 'CORRECTION_REQUIRED',
        body: `Application ${application.applicationNumber} needs correction: ${remarks.trim()}`,
      },
      APPROVED: {
        title: 'Application Approved',
        type: 'APPROVED',
        body: `Application ${application.applicationNumber} has been approved. Pass issuance is ready.`,
      },
      REJECTED: {
        title: 'Application Rejected',
        type: 'REJECTED',
        body: `Application ${application.applicationNumber} was rejected: ${remarks.trim()}`,
      },
    };

    const info = notifMap[nextStatus];
    await createNotification(application.studentUid, info.title, info.body, info.type);
    await writeAuditLog(
      reviewerUid,
      reviewerEmail,
      `REVIEW_${nextStatus}`,
      'Application',
      application.id,
      `${application.applicationNumber} marked ${nextStatus}. Remarks: ${remarks.trim() || 'None'}`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function issuePassForApplication(
  application: ApplicationRecord,
  studentPhotoUrl: string | undefined,
  issuerUid: string,
  issuerEmail: string,
): Promise<BusPassRecord> {
  const passId = application.id;
  const path = `passes/${passId}`;
  const passNumber = generateReferenceCode('OUPASS');
  const token = generateSecureToken();
  const issueDate = new Date().toISOString().slice(0, 10);
  const validFrom = application.requestedStartDate;
  const validUntil = computeExpiryDate(validFrom, application.duration as PassDuration);

  try {
    const passPayload = {
      passNumber,
      applicationId: application.id,
      studentUid: application.studentUid,
      studentName: application.studentName,
      enrollmentNumber: application.enrollmentNumber,
      studentPhotoUrl: studentPhotoUrl ?? '',
      routeId: application.routeId,
      routeName: application.routeName,
      busNumber: application.busNumber,
      pickupStop: application.pickupStop,
      destinationStop: application.destinationStop,
      issueDate,
      validFrom,
      validUntil,
      status: 'ACTIVE' as PassStatus,
      verificationToken: token,
      issuedByUid: issuerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'passes', passId), passPayload);

    await setDoc(doc(db, 'pass_verifications', token), {
      passNumber,
      studentInitials: getInitials(application.studentName),
      enrollmentMasked: maskEnrollment(application.enrollmentNumber),
      busNumber: application.busNumber,
      routeName: application.routeName,
      validFrom,
      validUntil,
      status: 'ACTIVE',
      updatedAt: serverTimestamp(),
    });

    await createNotification(
      application.studentUid,
      'Digital Bus Pass Issued',
      `Your digital bus pass ${passNumber} for ${application.busNumber} (${validFrom} to ${validUntil}) is active.`,
      'PASS_ISSUED',
    );
    await writeAuditLog(
      issuerUid,
      issuerEmail,
      'ISSUE_PASS',
      'BusPass',
      passId,
      `Issued pass ${passNumber} for application ${application.applicationNumber}.`,
    );

    return { id: passId, ...passPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePassLifecycle(
  pass: BusPassRecord,
  action: 'RENEW' | 'SUSPEND' | 'REVOKED' | 'ACTIVATE',
  actorUid: string,
  actorEmail: string,
  renewMonths: number = 1,
): Promise<void> {
  const path = `passes/${pass.id}`;
  let nextStatus: PassStatus = pass.status;
  let nextValidUntil = pass.validUntil;
  let notifType: NotificationType = 'PASS_RENEWED';
  let notifTitle = 'Bus Pass Updated';
  let notifMsg = '';

  if (action === 'RENEW') {
    nextStatus = 'ACTIVE';
    nextValidUntil = extendExpiryDate(pass.validUntil, renewMonths);
    notifType = 'PASS_RENEWED';
    notifTitle = 'Bus Pass Renewed';
    notifMsg = `Pass ${pass.passNumber} has been renewed until ${nextValidUntil}.`;
  } else if (action === 'SUSPEND') {
    nextStatus = 'SUSPENDED';
    notifType = 'PASS_SUSPENDED';
    notifTitle = 'Bus Pass Suspended';
    notifMsg = `Pass ${pass.passNumber} has been suspended. Contact the transport office.`;
  } else if (action === 'REVOKED') {
    nextStatus = 'REVOKED';
    notifType = 'PASS_REVOKED';
    notifTitle = 'Bus Pass Revoked';
    notifMsg = `Pass ${pass.passNumber} has been permanently revoked.`;
  } else {
    nextStatus = 'ACTIVE';
    notifType = 'PASS_RENEWED';
    notifTitle = 'Bus Pass Reactivated';
    notifMsg = `Pass ${pass.passNumber} is now active.`;
  }

  try {
    await updateDoc(doc(db, 'passes', pass.id), {
      validFrom: pass.validFrom,
      validUntil: nextValidUntil,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'pass_verifications', pass.verificationToken), {
      validFrom: pass.validFrom,
      validUntil: nextValidUntil,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await createNotification(pass.studentUid, notifTitle, notifMsg, notifType);
    await writeAuditLog(
      actorUid,
      actorEmail,
      `PASS_${action}`,
      'BusPass',
      pass.id,
      `Pass ${pass.passNumber}: ${action} -> status ${nextStatus}, validUntil ${nextValidUntil}.`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchStudentPasses(studentUid: string): Promise<BusPassRecord[]> {
  const path = 'passes';
  try {
    const q = query(collection(db, path), where('studentUid', '==', studentUid), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as BusPassRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllPasses(): Promise<BusPassRecord[]> {
  const path = 'passes';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as BusPassRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function verifyPassByToken(token: string): Promise<PassVerificationRecord | null> {
  const cleanToken = token.trim();
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(cleanToken)) return null;
  const path = `pass_verifications/${cleanToken}`;
  try {
    const snap = await getDoc(doc(db, 'pass_verifications', cleanToken));
    if (!snap.exists()) return null;
    return { token: cleanToken, ...(snap.data() as Omit<PassVerificationRecord, 'token'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchNotifications(userId: string): Promise<NotificationRecord[]> {
  const path = 'notifications';
  try {
    const q = query(collection(db, path), where('userId', '==', userId), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as NotificationRecord)
      .reverse();
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createNotification(
  userId: string,
  title: string,
  message: string,
  notificationType: NotificationType,
): Promise<void> {
  const id = makeDocId('notif');
  try {
    await setDoc(doc(db, 'notifications', id), {
      userId,
      title: title.slice(0, 120),
      message: message.slice(0, 500),
      notificationType,
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(notifications: NotificationRecord[]): Promise<void> {
  const unread = notifications.filter((n) => !n.isRead);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const item of unread.slice(0, 50)) {
      batch.update(doc(db, 'notifications', item.id), { isRead: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export async function fetchAllStudents(): Promise<UserAccount[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserAccount);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function toggleUserActiveStatus(
  student: UserAccount,
  isActive: boolean,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const path = `users/${student.uid}`;
  try {
    await updateDoc(doc(db, 'users', student.uid), {
      isActive,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actorUid,
      actorEmail,
      isActive ? 'REACTIVATE_USER' : 'DEACTIVATE_USER',
      'UserAccount',
      student.uid,
      `${isActive ? 'Reactivated' : 'Deactivated'} student ${student.fullName} (${student.enrollmentNumber}).`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchStaffMembers(): Promise<StaffMember[]> {
  const path = 'staff';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StaffMember);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveStaffMember(
  staff: Omit<StaffMember, 'createdAt' | 'updatedAt'>,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const path = `staff/${staff.uid}`;
  const normalizedBuses = staff.assignedBusNumbers
    .map((b) => b.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 10);
  try {
    const existing = await getDoc(doc(db, 'staff', staff.uid));
    if (existing.exists()) {
      await updateDoc(doc(db, 'staff', staff.uid), {
        fullName: staff.fullName.trim(),
        assignedBusNumbers: normalizedBuses,
        isActive: staff.isActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'staff', staff.uid), {
        uid: staff.uid.trim(),
        email: staff.email.trim(),
        fullName: staff.fullName.trim(),
        assignedBusNumbers: normalizedBuses,
        isActive: staff.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditLog(actorUid, actorEmail, 'UPSERT_STAFF', 'StaffMember', staff.uid, `Updated staff access for ${staff.email}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAuditLogs(): Promise<AuditLogRecord[]> {
  const path = 'audit_logs';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AuditLogRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function writeAuditLog(
  actorUid: string,
  actorEmail: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string,
): Promise<void> {
  const id = makeDocId('log');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      actorUid,
      actorEmail,
      action: action.slice(0, 80),
      entityType: entityType.slice(0, 40),
      entityId: entityId.slice(0, 128),
      details: details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `audit_logs/${id}`);
  }
}

export async function fetchOwnStaffRecord(uid: string): Promise<StaffMember | null> {
  try {
    const snap = await getDoc(doc(db, 'staff', uid));
    if (!snap.exists()) return null;
    return snap.data() as StaffMember;
  } catch {
    return null;
  }
}

export interface PublishBusLocationInput {
  busId: string;
  busNumber: string;
  routeId: string;
  routeName: string;
  driverUid: string;
  driverName: string;
  lat: number;
  lng: number;
  accuracyM: number;
  speedKmh: number;
  headingDeg: number;
  isSharing: boolean;
  startedAt: string;
}

export async function publishBusLocation(input: PublishBusLocationInput): Promise<void> {
  const path = `bus_locations/${input.busId}`;
  const clampedAccuracy = Math.min(50000, Math.max(0, Number.isFinite(input.accuracyM) ? Math.round(input.accuracyM) : 0));
  const clampedSpeed = Math.min(200, Math.max(0, Number.isFinite(input.speedKmh) ? Math.round(input.speedKmh * 10) / 10 : 0));
  const clampedHeading = Number.isFinite(input.headingDeg) && input.headingDeg >= 0 && input.headingDeg <= 360
    ? Math.round(input.headingDeg)
    : -1;

  try {
    await setDoc(doc(db, 'bus_locations', input.busId), {
      busId: input.busId,
      busNumber: input.busNumber,
      routeId: input.routeId.slice(0, 128),
      routeName: input.routeName.slice(0, 120),
      driverUid: input.driverUid,
      driverName: input.driverName.trim().slice(0, 120),
      lat: Number(input.lat.toFixed(6)),
      lng: Number(input.lng.toFixed(6)),
      accuracyM: clampedAccuracy,
      speedKmh: clampedSpeed,
      headingDeg: clampedHeading,
      isSharing: input.isSharing,
      startedAt: input.startedAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToBusLocations(
  onUpdate: (locations: BusLocationRecord[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const q = query(collection(db, 'bus_locations'), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const records = snapshot.docs.map((d) => ({
        ...(d.data() as BusLocationRecord),
        busId: d.id,
      }));
      onUpdate(records);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        console.error('Bus locations subscription error:', err);
      }
    },
  );
}

export async function fetchOwnStaffAccessRequest(uid: string): Promise<StaffAccessRequestRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'staff_requests', uid));
    if (!snap.exists()) return null;
    return snap.data() as StaffAccessRequestRecord;
  } catch {
    return null;
  }
}

export async function fetchAllStaffAccessRequests(): Promise<StaffAccessRequestRecord[]> {
  const path = 'staff_requests';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StaffAccessRequestRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function submitStaffAccessRequest(input: {
  uid: string;
  email: string;
  fullName: string;
  phoneNumber: string;
  requestedBusNumber: string;
}): Promise<StaffAccessRequestRecord> {
  const path = `staff_requests/${input.uid}`;
  try {
    const existing = await getDoc(doc(db, 'staff_requests', input.uid));
    const cleanName = input.fullName.trim().slice(0, 120);
    const cleanPhone = input.phoneNumber.trim().slice(0, 20);
    const cleanBus = input.requestedBusNumber.trim().slice(0, 30);

    if (existing.exists()) {
      const curr = existing.data() as StaffAccessRequestRecord;
      if (curr.status === 'REJECTED') {
        await updateDoc(doc(db, 'staff_requests', input.uid), {
          fullName: cleanName,
          phoneNumber: cleanPhone,
          requestedBusNumber: cleanBus,
          status: 'PENDING',
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await setDoc(doc(db, 'staff_requests', input.uid), {
        uid: input.uid,
        email: input.email,
        fullName: cleanName,
        phoneNumber: cleanPhone,
        requestedBusNumber: cleanBus,
        status: 'PENDING',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      uid: input.uid,
      email: input.email,
      fullName: cleanName,
      phoneNumber: cleanPhone,
      requestedBusNumber: cleanBus,
      status: 'PENDING',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function approveStaffAccessRequest(
  request: StaffAccessRequestRecord,
  assignedBusNumbers: string[],
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const cleanBuses = assignedBusNumbers
    .map((b) => b.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 10);

  try {
    // 1. Grant active staff record
    await saveStaffMember(
      {
        uid: request.uid,
        email: request.email,
        fullName: request.fullName,
        assignedBusNumbers: cleanBuses,
        isActive: true,
      },
      actorUid,
      actorEmail,
    );

    // 2. Mark request approved
    await updateDoc(doc(db, 'staff_requests', request.uid), {
      status: 'APPROVED',
      adminRemarks: `Approved with assigned bus(es): ${cleanBuses.join(', ') || 'None'}`,
      reviewedByEmail: actorEmail,
      updatedAt: serverTimestamp(),
    });

    // 3. If user profile already exists, promote role field for consistency
    const userSnap = await getDoc(doc(db, 'users', request.uid));
    if (userSnap.exists()) {
      await updateDoc(doc(db, 'users', request.uid), {
        role: 'STAFF',
        updatedAt: serverTimestamp(),
      });
    }

    await writeAuditLog(
      actorUid,
      actorEmail,
      'APPROVE_STAFF_REQUEST',
      'StaffAccessRequest',
      request.uid,
      `Approved staff access for ${request.email} (${cleanBuses.join(', ')})`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `staff_requests/${request.uid}`);
  }
}

export async function rejectStaffAccessRequest(
  request: StaffAccessRequestRecord,
  remarks: string,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const path = `staff_requests/${request.uid}`;
  try {
    await updateDoc(doc(db, 'staff_requests', request.uid), {
      status: 'REJECTED',
      adminRemarks: remarks.trim().slice(0, 500) || 'Not verified as transportation staff.',
      reviewedByEmail: actorEmail,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actorUid,
      actorEmail,
      'REJECT_STAFF_REQUEST',
      'StaffAccessRequest',
      request.uid,
      `Rejected staff access request for ${request.email}.`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitHelpdeskInquiry(input: {
  name: string;
  email: string;
  message: string;
  userUid?: string;
}): Promise<void> {
  const id = makeDocId('inq');
  const path = `helpdesk_inquiries/${id}`;
  try {
    const payload: Record<string, unknown> = {
      name: input.name.trim().slice(0, 120),
      email: input.email.trim().slice(0, 160),
      message: input.message.trim().slice(0, 1000),
      status: 'OPEN',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.userUid) {
      payload.userUid = input.userUid;
    }
    await setDoc(doc(db, 'helpdesk_inquiries', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAllHelpdeskInquiries(): Promise<HelpdeskInquiryRecord[]> {
  const path = 'helpdesk_inquiries';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as HelpdeskInquiryRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateHelpdeskInquiryStatus(
  inquiryId: string,
  status: HelpdeskInquiryStatus,
  adminNotes: string,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const path = `helpdesk_inquiries/${inquiryId}`;
  try {
    await updateDoc(doc(db, 'helpdesk_inquiries', inquiryId), {
      status,
      adminNotes: adminNotes.trim().slice(0, 500),
      reviewedByEmail: actorEmail,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      actorUid,
      actorEmail,
      status === 'RESOLVED' ? 'RESOLVE_INQUIRY' : 'REOPEN_INQUIRY',
      'HelpdeskInquiry',
      inquiryId,
      `Marked helpdesk inquiry ${inquiryId} as ${status}.`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHelpdeskInquiry(
  inquiryId: string,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const path = `helpdesk_inquiries/${inquiryId}`;
  try {
    await deleteDoc(doc(db, 'helpdesk_inquiries', inquiryId));
    await writeAuditLog(
      actorUid,
      actorEmail,
      'DELETE_INQUIRY',
      'HelpdeskInquiry',
      inquiryId,
      `Deleted helpdesk inquiry ${inquiryId}.`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
