# Security Specification — College Bus Pass Management System

## 1. Data Invariants
1. Students can only create `/users/{uid}` with `role: 'STUDENT'` and `isActive: true`, and can never self-elevate to `STAFF` or `ADMIN`.
2. Students can only read and list their own `/applications`, `/passes`, and `/notifications`.
3. Every `/applications/{applicationId}` must reference an existing `/routes/{routeId}`, enforce `status == 'PENDING'` on creation, and enforce valid state transitions (`CORRECTION_REQUIRED -> PENDING` or `PENDING/CORRECTION_REQUIRED -> CANCELLED` by owner; admin transitions by admin only).
4. `/passes/{passId}` uses `passId == applicationId` and requires the referenced application to exist and have `status == 'APPROVED'`, structurally preventing duplicate pass issuance.
5. `/pass_verifications/{token}` allows `get` by valid unguessable token without exposing PII and strictly denies `list` to prevent token scraping.
6. `/audit_logs/{logId}` is append-only for admins (`update, delete: if false`).
7. All writes require verified authentication (`request.auth.token.email_verified == true`) and server timestamps (`request.time`).

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Role Self-Elevation on Create**: Student creates `/users/stu1` with `{ role: 'ADMIN', ... }`.
2. **Role Escalation on Update**: Student updates `/users/stu1` changing `role` to `'ADMIN'` or `isActive` to `false`.
3. **Unverified Email Spoofing**: User with `email: 'sahilchoudhary81094@gmail.com'` and `email_verified: false` writes to `/routes/r1`.
4. **Shadow Field Injection**: Student creates `/applications/app1` with extra key `isPreApproved: true`.
5. **Cross-Student Application Read**: Student `stu2` reads `/applications/app_of_stu1`.
6. **Blanket List Query Scraping**: Student `stu2` lists `/applications` without `where('studentUid', '==', 'stu2')`.
7. **State Shortcutting**: Student creates `/applications/app1` with `status: 'APPROVED'`.
8. **Terminal State Tampering**: Student updates an `'APPROVED'` or `'REJECTED'` application back to `'PENDING'`.
9. **Unauthorized Pass Issuance**: Student writes directly to `/passes/app1`.
10. **Duplicate / Unapproved Pass Issuance**: Admin creates `/passes/app_pending` when `/applications/app_pending` has `status: 'PENDING'`.
11. **Token Scraping via List**: Public user runs `list` on `/pass_verifications`.
12. **Resource Poisoning (ID & String Size)**: Attacker sends a 2,000-character document ID or 100KB string in `fullName`.
