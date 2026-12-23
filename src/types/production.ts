export type InstitutionConfig = {
  name: string;
  shortName: string;
  appEnv: 'development' | 'staging' | 'production';
};

export type CustomClaimRole = 'student' | 'driver' | 'conductor' | 'admin';

export type TelemetrySourceRole = 'driver' | 'conductor';

export type PaymentStatus = 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';

export interface PaymentReceiptRecord {
  id: string;
  receiptNumber: string;
  applicationId: string;
  passNumber?: string;
  studentUid: string;
  studentName: string;
  enrollmentNumber: string;
  amountInr: number;
  currency: 'INR';
  gateway: 'RAZORPAY' | 'UPI' | 'ADMIN_WAIVER';
  gatewayPaymentId?: string;
  status: PaymentStatus;
  paidAt?: string;
  createdAt?: unknown;
}

export interface RouteTransferRequest {
  id: string;
  passId: string;
  passNumber: string;
  studentUid: string;
  fromRouteId: string;
  fromBusNumber: string;
  toRouteId: string;
  toBusNumber: string;
  remainingDays: number;
  proRatedCreditInr: number;
  newRouteFeeInr: number;
  amountDueInr: number;
  refundInr: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt?: unknown;
}

export interface FleetComplianceRecord {
  fitnessExpiryDate?: string;
  insuranceExpiryDate?: string;
  pucExpiryDate?: string;
  driverLicenseExpiryDate?: string;
}

export type ComplianceState = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'MISSING';

export interface ComplianceItemStatus {
  key: keyof FleetComplianceRecord;
  label: string;
  expiryDate?: string;
  daysRemaining: number | null;
  state: ComplianceState;
}

export interface RosterStudentRecord {
  enrollmentNumber: string;
  fullName: string;
  email: string;
  course: string;
  eligible: boolean;
  reason?: string;
}

export interface RotatingQrPayload {
  v: 1;
  passId: string;
  passNumber: string;
  routeId: string;
  busId: string;
  busNumber: string;
  studentPhotoUrl: string;
  iat: number; // unix seconds
  exp: number; // unix seconds
}

export interface OfflineAllowListEntry {
  verificationToken: string;
  passId: string;
  passNumber: string;
  studentInitials: string;
  enrollmentMasked: string;
  busNumber: string;
  routeName: string;
  validFrom: string;
  validUntil: string;
  status: 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' | 'REVOKED';
  cachedAtMs: number;
}

export interface BoardingScanRecord {
  id: string;
  passNumber: string;
  tokenHash: string;
  busNumber: string;
  routeName: string;
  scannerUid: string;
  scannedAtMs: number;
  result: 'ALLOWED' | 'DENIED_INVALID' | 'DENIED_EXPIRED' | 'DUPLICATE_CROSS_BUS';
  offline: boolean;
  synced: boolean;
  note?: string;
}

export interface LiveSourcePing {
  sourceRole: TelemetrySourceRole;
  busId: string;
  busNumber: string;
  routeId: string;
  routeName: string;
  uid: string;
  displayName: string;
  lat: number;
  lng: number;
  accuracyMeters: number;
  speedKmh: number;
  headingDeg: number;
  tripActive: boolean;
  updatedAtMs: number;
}

export interface ArbitratedBusPing {
  busId: string;
  active: LiveSourcePing | null;
  sourceLabel: 'GPS: Driver' | 'GPS: Conductor (Backup)' | 'OFFLINE';
  promotedReason: string;
  signalAgeSec: number;
  stale: boolean;
}
