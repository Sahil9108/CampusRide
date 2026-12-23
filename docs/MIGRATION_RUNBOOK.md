# CampusRide (CBPMS) — Production Migration & Rollout Runbook

Target institution: **Oriental University, Indore** (modular via `VITE_INSTITUTION_NAME`).

---

## 1. Environment Variables

Configure separate `.env.staging` and `.env.production` (or GitHub Actions / Cloud Run secrets):

| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_APP_ENV` | Client | `staging` or `production` |
| `VITE_INSTITUTION_NAME` | Client | Display name (defaults to `Oriental University, Indore`) |
| `VITE_FIREBASE_*` | Client | Override project config per environment |
| `VITE_FIREBASE_DATABASE_URL` | Client | Enable RTDB dual-phone live GPS stream (`liveBuses/{busId}/sources/{role}`) |
| `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` | Client | Enable Firebase App Check on web |
| `VITE_GOOGLE_MAPS_API_KEY` | Client | Referrer-restricted Google Maps Platform browser key |
| `VITE_SENTRY_DSN` | Client | Optional Sentry error monitoring DSN |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Functions Secret Manager | Payment gateway API credentials |
| `RAZORPAY_WEBHOOK_SECRET` | Functions Secret Manager | HMAC verification for `razorpayWebhook` |
| `QR_SIGNING_SECRET` | Functions Secret Manager | HMAC-SHA256 secret for 45s rotating QR tokens |

Set server secrets before deploying Cloud Functions (requires Firebase **Blaze** plan):
```bash
firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET
firebase functions:secrets:set QR_SIGNING_SECRET
```

---

## 2. Local Emulator & Test Commands

```bash
# Unit tests (logic + production arbitration/QR/compliance/CSV)
npx tsx --test src/lib/cbpms-logic.test.ts src/lib/cbpms-production.test.ts

# TypeScript & Firestore security rules lint
npm run lint
npx eslint firestore.rules

# Start full local Firebase Emulator Suite (Auth, Firestore, RTDB, Functions)
firebase emulators:start --only auth,firestore,database,functions

# Build & deploy rules + Cloud Functions
cd functions && npm install && npm run build && cd ..
firebase deploy --only firestore:rules,database:rules,functions
```

---

## 3. Production Security & Observability Checklist

- [ ] **Google Cloud API Key Restrictions**: Restrict `VITE_GOOGLE_MAPS_API_KEY` by exact HTTP referrers (`https://sahil9108.github.io/*`, production domain) and limit to *Maps JavaScript API*.
- [ ] **App Check Enforcement**: Register the web app with reCAPTCHA Enterprise, configure `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY`, monitor metrics in Firebase Console for 48 hours, then flip Enforcement ON for Firestore, RTDB, and Functions.
- [ ] **Custom Claims Migration**: Run `setStaffRoleClaim` for existing staff/admin accounts so `driver`, `conductor`, and `admin` claims are minted (existing marker docs remain supported during transition).
- [ ] **Budget Alerts & Backups**: Configure GCP Billing Budget alerts (50% / 80% / 100%) and schedule daily Firestore exports to a regional Cloud Storage bucket:
  ```bash
  gcloud firestore export gs://<BACKUP_BUCKET>/daily/$(date +%F) --database='(default)'
  ```
- [ ] **CI/CD Gates**: Every PR/push to `main` runs `tsc --noEmit`, `eslint firestore.rules`, unit tests, and `vite build` via `.github/workflows/deploy.yml`.

---

## 4. Campus Pilot Checklist (1–2 Weeks)

1. Seed fleet buses/routes (`Admin Portal → Initialize Fleet in Database`) and enter Statutory Compliance expiry dates (Fitness, Insurance, PUC, Driver License).
2. Import active ERP student roster CSV under **Manage Buses → Bulk CSV Student Roster Import**.
3. Equip 2 pilot buses with both a **Driver (Primary)** and **Conductor (Backup)** phone; confirm automatic failover when Driver phone is toggled to Airplane Mode for >30s.
4. Have conductors tap **Cache Allow-List** on campus Wi-Fi every morning before departure so boarding verification works seamlessly in low-signal corridors.
5. Verify cross-bus duplicate scan warning triggers when the same pass is scanned on two different buses within 30 minutes.

---

## 5. Fallback Boarding Procedure

If a student's phone battery dies or cellular signal drops completely:
1. Conductor uses the offline-cached **Pass Verification** screen (search by enrollment/pass token cached in IndexedDB).
2. Verify photo/initials & masked enrollment number against physical College ID card.
3. Log manual boarding note on the route clipboard; reconcile into **Admin Portal → Audit Log** upon reaching campus.
