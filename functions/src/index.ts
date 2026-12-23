import * as crypto from 'node:crypto';
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions/v2';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';

admin.initializeApp();
const db = admin.firestore();

const RAZORPAY_WEBHOOK_SECRET = defineSecret('RAZORPAY_WEBHOOK_SECRET');
const QR_SIGNING_SECRET = defineSecret('QR_SIGNING_SECRET');

type ClaimRole = 'student' | 'driver' | 'conductor' | 'admin';

function requireAdmin(auth: { uid: string; token: Record<string, unknown> } | undefined): void {
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const email = typeof auth.token.email === 'string' ? auth.token.email.toLowerCase() : '';
  const isBootstrapped =
    auth.token.email_verified === true &&
    (email === 'sahilchoudhary81094@gmail.com' || email === 'kunalsinghmirdha6@gmail.com');
  if (auth.token.role !== 'admin' && !isBootstrapped) {
    throw new HttpsError('permission-denied', 'Administrator custom claim required.');
  }
}

function signRotatingPayload(payload: Record<string, unknown>, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`cr1.${encoded}`)
    .digest('base64url');
  return `cr1.${encoded}.${sig}`;
}

function verifyRotatingToken(token: string, secret: string): { valid: boolean; payload?: Record<string, unknown>; reason?: string } {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'cr1') return { valid: false, reason: 'MALFORMED' };
  const expected = crypto.createHmac('sha256', secret).update(`cr1.${parts[1]}`).digest();
  const actual = Buffer.from(parts[2], 'base64url');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return { valid: false, reason: 'BAD_SIGNATURE' };
  }
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
  const exp = Number(payload.exp ?? 0);
  if (Math.floor(Date.now() / 1000) > exp) {
    return { valid: false, reason: 'EXPIRED', payload };
  }
  return { valid: true, payload };
}

/**
 * 1. Assign Firebase Auth custom claims (student | driver | conductor | admin)
 *    along with assignedBusIds for strict RTDB and Firestore RBAC enforcement.
 */
export const setStaffRoleClaim = onCall({ enforceAppCheck: true }, async (request) => {
  requireAdmin(request.auth);
  const { targetUid, role, assignedBusIds } = request.data as {
    targetUid: string;
    role: ClaimRole;
    assignedBusIds?: string[];
  };
  if (!targetUid || !['student', 'driver', 'conductor', 'admin'].includes(role)) {
    throw new HttpsError('invalid-argument', 'Valid targetUid and role are required.');
  }

  const cleanBusIds = Array.isArray(assignedBusIds)
    ? assignedBusIds.map((b) => String(b).trim()).filter(Boolean).slice(0, 10)
    : [];

  await admin.auth().setCustomUserClaims(targetUid, {
    role,
    assignedBusIds: cleanBusIds,
  });

  await db.collection('audit_logs').add({
    actorUid: request.auth!.uid,
    actorEmail: String(request.auth!.token.email ?? ''),
    action: 'SET_CUSTOM_CLAIM',
    entityType: 'UserAuth',
    entityId: targetUid,
    details: JSON.stringify({ role, assignedBusIds: cleanBusIds }),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  logger.info('Updated user custom claims', { targetUid, role, busCount: cleanBusIds.length });
  return { ok: true, targetUid, role, assignedBusIds: cleanBusIds };
});

/**
 * 2. Issue a short-lived rotating HMAC-SHA256 QR token (45s TTL) for an ACTIVE pass.
 */
export const issueRotatingQrToken = onCall(
  { enforceAppCheck: true, secrets: [QR_SIGNING_SECRET] },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
    const { passId } = request.data as { passId: string };
    if (!passId) throw new HttpsError('invalid-argument', 'passId is required.');

    const passSnap = await db.collection('passes').doc(passId).get();
    if (!passSnap.exists) throw new HttpsError('not-found', 'Bus pass not found.');
    const pass = passSnap.data()!;
    if (pass.studentUid !== request.auth.uid && request.auth.token.role !== 'admin') {
      throw new HttpsError('permission-denied', 'Cannot issue QR token for another student.');
    }
    if (pass.status !== 'ACTIVE') {
      throw new HttpsError('failed-precondition', `Pass status is ${pass.status}.`);
    }

    const iat = Math.floor(Date.now() / 1000);
    const ttlSec = 45;
    const payload = {
      v: 1,
      passId: passSnap.id,
      passNumber: pass.passNumber,
      routeId: pass.routeId,
      busId: pass.busId ?? pass.busNumber,
      busNumber: pass.busNumber,
      studentPhotoUrl: pass.studentPhotoUrl ?? '',
      iat,
      exp: iat + ttlSec,
    };

    const token = signRotatingPayload(payload, QR_SIGNING_SECRET.value());
    return { token, expiresAtUnix: iat + ttlSec, ttlSec };
  },
);

/**
 * 3. Server-side rotating QR token verification with live revocation check.
 */
export const verifyRotatingQrTokenFn = onCall(
  { enforceAppCheck: true, secrets: [QR_SIGNING_SECRET] },
  async (request) => {
    const { token } = request.data as { token: string };
    if (!token) throw new HttpsError('invalid-argument', 'token is required.');
    const check = verifyRotatingToken(token, QR_SIGNING_SECRET.value());
    if (!check.valid || !check.payload) {
      return { valid: false, reason: check.reason ?? 'INVALID' };
    }
    const passSnap = await db.collection('passes').doc(String(check.payload.passId)).get();
    if (!passSnap.exists) return { valid: false, reason: 'NOT_FOUND' };
    const pass = passSnap.data()!;
    return {
      valid: pass.status === 'ACTIVE',
      status: pass.status,
      passNumber: pass.passNumber,
      busNumber: pass.busNumber,
      routeName: pass.routeName,
      studentPhotoUrl: pass.studentPhotoUrl ?? '',
      validUntil: pass.validUntil,
    };
  },
);

/**
 * 4. Idempotent Razorpay/UPI payment webhook with HMAC signature verification,
 *    server-side fee lookup, transactional seat lock (bookedSeats <= capacity),
 *    receipt creation, and PENDING -> APPROVED -> ACTIVE pass issuance.
 */
export const razorpayWebhook = onRequest(
  { secrets: [RAZORPAY_WEBHOOK_SECRET] },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }

    const signature = String(req.get('x-razorpay-signature') ?? '');
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    const expected = crypto
      .createHmac('sha256', RAZORPAY_WEBHOOK_SECRET.value())
      .update(rawBody)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      logger.warn('Rejected payment webhook with invalid HMAC signature');
      res.status(401).json({ error: 'Invalid signature' });
      return;
    }

    const event = req.body as {
      event?: string;
      payload?: { payment?: { entity?: { id?: string; amount?: number; notes?: { applicationId?: string } } } };
    };
    const payment = event.payload?.payment?.entity;
    const paymentId = payment?.id;
    const applicationId = payment?.notes?.applicationId;

    if (event.event !== 'payment.captured' || !paymentId || !applicationId) {
      res.status(200).json({ ignored: true });
      return;
    }

    const receiptRef = db.collection('payment_receipts').doc(paymentId);
    const appRef = db.collection('applications').doc(applicationId);

    try {
      const outcome = await db.runTransaction(async (tx) => {
        const existingReceipt = await tx.get(receiptRef);
        if (existingReceipt.exists) {
          return { idempotentReplay: true };
        }
        const appSnap = await tx.get(appRef);
        if (!appSnap.exists) throw new Error('APPLICATION_NOT_FOUND');
        const appData = appSnap.data()!;

        const settingsSnap = await tx.get(db.collection('settings').doc('public_config'));
        const cfg = settingsSnap.data() ?? { monthlyFee: 1200, semesterFee: 6000, annualFee: 11000 };
        const expectedFeeInr =
          appData.duration === 'MONTHLY'
            ? Number(cfg.monthlyFee)
            : appData.duration === 'ANNUAL'
              ? Number(cfg.annualFee)
              : Number(cfg.semesterFee);

        const paidInr = Math.round(Number(payment.amount ?? 0) / 100);
        if (paidInr < expectedFeeInr) {
          throw new Error(`AMOUNT_MISMATCH:${paidInr}<${expectedFeeInr}`);
        }

        const routeRef = db.collection('routes').doc(String(appData.routeId));
        const routeSnap = await tx.get(routeRef);
        if (!routeSnap.exists) throw new Error('ROUTE_NOT_FOUND');
        const routeData = routeSnap.data()!;

        const busSnap = await tx.get(db.collection('buses').doc(String(routeData.busId)));
        const capacity = Number(busSnap.data()?.capacity ?? 48);
        const bookedSeats = Number(routeData.bookedSeats ?? 0);
        if (bookedSeats >= capacity) {
          throw new Error('BUS_FULL');
        }

        const nowIso = new Date().toISOString().slice(0, 10);
        const token = crypto.randomBytes(18).toString('base64url');
        const passNumber = `OU-${nowIso.slice(0, 4)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const receiptNumber = `RCP-${nowIso.replace(/-/g, '')}-${paymentId.slice(-6).toUpperCase()}`;

        tx.update(routeRef, { bookedSeats: bookedSeats + 1 });
        tx.update(appRef, {
          status: 'APPROVED',
          adminRemarks: `Auto-verified payment ${receiptNumber}`,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        tx.set(receiptRef, {
          receiptNumber,
          applicationId,
          passNumber,
          studentUid: appData.studentUid,
          studentName: appData.studentName,
          enrollmentNumber: appData.enrollmentNumber,
          amountInr: paidInr,
          currency: 'INR',
          gateway: 'RAZORPAY',
          gatewayPaymentId: paymentId,
          status: 'PAID',
          paidAt: new Date().toISOString(),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        tx.set(db.collection('passes').doc(applicationId), {
          passNumber,
          applicationId,
          studentUid: appData.studentUid,
          studentName: appData.studentName,
          enrollmentNumber: appData.enrollmentNumber,
          routeId: appData.routeId,
          routeName: appData.routeName,
          busNumber: appData.busNumber,
          pickupStop: appData.pickupStop,
          destinationStop: appData.destinationStop,
          issueDate: nowIso,
          validFrom: appData.requestedStartDate,
          validUntil: nowIso, // Set duration offset in production deployment
          status: 'ACTIVE',
          verificationToken: token,
          issuedByUid: 'cloud-function-webhook',
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        return { idempotentReplay: false, passNumber, receiptNumber };
      });

      logger.info('Processed payment webhook', { paymentId, applicationId, outcome });
      res.status(200).json({ ok: true, ...outcome });
    } catch (err) {
      logger.error('Payment webhook transaction failed', {
        paymentId,
        applicationId,
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(409).json({ error: err instanceof Error ? err.message : 'Transaction failed' });
    }
  },
);

/**
 * 5. Scheduled daily expiry reminder job (7d and 1d before pass expiration).
 */
export const dailyExpiryReminderJob = onSchedule('every day 07:00', async () => {
  const now = Date.now();
  const activePasses = await db.collection('passes').where('status', '==', 'ACTIVE').get();
  let reminders = 0;

  for (const docSnap of activePasses.docs) {
    const pass = docSnap.data();
    const daysLeft = Math.ceil((Date.parse(String(pass.validUntil)) - now) / 86_400_000);
    if (daysLeft === 7 || daysLeft === 1) {
      await db.collection('notifications').add({
        userId: pass.studentUid,
        title: daysLeft === 1 ? 'Bus Pass Expires Tomorrow' : 'Bus Pass Expiring in 7 Days',
        message: `Pass ${pass.passNumber} (${pass.busNumber}) expires on ${pass.validUntil}. Renew online to avoid interruption.`,
        notificationType: 'EXPIRY_REMINDER',
        isRead: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      reminders += 1;
    }
  }

  logger.info('Completed daily expiry reminder sweep', {
    checked: activePasses.size,
    remindersSent: reminders,
  });
});
