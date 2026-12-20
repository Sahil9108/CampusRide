export type UserRole = 'STUDENT' | 'STAFF' | 'ADMIN';

export type BusStatus = 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE';
export type RouteStatus = 'ACTIVE' | 'INACTIVE';

export type PassDuration = 'MONTHLY' | 'SEMESTER' | 'ANNUAL';

export type ApplicationStatus =
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'CORRECTION_REQUIRED'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';

export type PassStatus = 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' | 'REVOKED';

export type NotificationType =
  | 'REGISTRATION'
  | 'APPLICATION_SUBMITTED'
  | 'UNDER_REVIEW'
  | 'CORRECTION_REQUIRED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PASS_ISSUED'
  | 'PASS_RENEWED'
  | 'PASS_SUSPENDED'
  | 'PASS_REVOKED'
  | 'EXPIRY_REMINDER';

export const FIELD_LIMITS = {
  fullNameMin: 2,
  fullNameMax: 120,
  enrollmentMin: 3,
  enrollmentMax: 40,
  phoneMin: 7,
  phoneMax: 20,
  courseMin: 2,
  courseMax: 80,
  semesterMin: 1,
  semesterMax: 20,
  remarksMax: 500,
  routeNameMax: 120,
  busNumberMax: 30,
  stopNameMax: 120,
  maxStopsPerRoute: 20,
} as const;

export interface UserAccount {
  uid: string;
  email: string;
  fullName: string;
  enrollmentNumber: string;
  phoneNumber: string;
  course: string;
  semester: string;
  role: UserRole;
  isActive: boolean;
  photoUrl?: string;
  termsAccepted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffMember {
  uid: string;
  email: string;
  fullName: string;
  assignedBusNumbers: string[];
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BusRecord {
  id: string;
  busNumber: string;
  registrationNumber: string;
  capacity: number;
  driverName: string;
  status: BusStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BusStopItem {
  stopOrder: number;
  stopName: string;
  arrivalTime: string;
  departureTime: string;
}

export interface RouteRecord {
  id: string;
  routeName: string;
  busId: string;
  busNumber: string;
  startLocation: string;
  destination: string;
  status: RouteStatus;
  stops: BusStopItem[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ApplicationRecord {
  id: string;
  applicationNumber: string;
  studentUid: string;
  studentName: string;
  enrollmentNumber: string;
  studentCourse: string;
  studentSemester: string;
  routeId: string;
  routeName: string;
  busNumber: string;
  pickupStop: string;
  destinationStop: string;
  duration: PassDuration;
  requestedStartDate: string;
  feeAmount: number;
  documentType: string;
  documentFileName: string;
  documentSizeKb: number;
  status: ApplicationStatus;
  adminRemarks?: string;
  reviewedByUid?: string;
  reviewedByEmail?: string;
  reviewedAt?: string;
  submittedAt?: unknown;
  updatedAt?: unknown;
}

export interface BusPassRecord {
  id: string;
  passNumber: string;
  applicationId: string;
  studentUid: string;
  studentName: string;
  enrollmentNumber: string;
  studentPhotoUrl?: string;
  routeId: string;
  routeName: string;
  busNumber: string;
  pickupStop: string;
  destinationStop: string;
  issueDate: string;
  validFrom: string;
  validUntil: string;
  status: PassStatus;
  verificationToken: string;
  issuedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PassVerificationRecord {
  token: string;
  passNumber: string;
  studentInitials: string;
  enrollmentMasked: string;
  busNumber: string;
  routeName: string;
  validFrom: string;
  validUntil: string;
  status: PassStatus;
  updatedAt?: unknown;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  message: string;
  notificationType: NotificationType;
  isRead: boolean;
  createdAt?: unknown;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt?: unknown;
}

export interface SystemSettingsRecord {
  monthlyFee: number;
  semesterFee: number;
  annualFee: number;
  maxUploadSizeMb: number;
  requiredDocumentTypes: string[];
  expiryReminderDays: number;
  supportEmail: string;
  supportPhone: string;
  seeded?: boolean;
  updatedAt?: unknown;
}

export type TrackingFreshness = 'LIVE' | 'STALE' | 'OFFLINE';

export interface BusLocationRecord {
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
  updatedAt?: unknown;
}

export type StaffRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface StaffAccessRequestRecord {
  uid: string;
  email: string;
  fullName: string;
  phoneNumber: string;
  requestedBusNumber: string;
  status: StaffRequestStatus;
  adminRemarks?: string;
  reviewedByEmail?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type HelpdeskInquiryStatus = 'OPEN' | 'RESOLVED';

export interface HelpdeskInquiryRecord {
  id: string;
  name: string;
  email: string;
  message: string;
  status: HelpdeskInquiryStatus;
  userUid?: string;
  adminNotes?: string;
  reviewedByEmail?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
