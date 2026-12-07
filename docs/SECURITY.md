# TipTable Security Architecture & Threat Model

This document outlines the threat model, technical security controls, data protection policies, and incident response procedures for the TipTable platform.

---

## 1. STRIDE Threat Model

| Threat Category            | Potential Attack Vector                                                                                             | TipTable Architectural Defense                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Spoofing**               | Attacker impersonates an admin user or generates fake QR tokens.                                                    | - Argon2id password hashing + mandatory TOTP MFA.<br/>- Cryptographic high-entropy QR lookup tokens (`qr_tokens`).<br/>- Dual isolated auth realms for Admin and Portal users.<br/>- Token rotation and session family tracking.                                                                                                                                                                                                                                                                                              |
| **Tampering**              | Attacker substitutes a waiter's VPA with their own, or alters table QR codes.                                       | - AES-256-GCM authenticated encryption on VPAs at rest.<br/>- Strict VPA change authorization, optional cooling-off period, and immutable audit logs.<br/>- Physical QR tamper protection: restaurant branding and table verification code displayed prominently in customer app.                                                                                                                                                                                                                                             |
| **Repudiation**            | An admin claims they did not delete staff, or a platform agent denies changing billing.                             | - Immutable, append-only `audit_logs` table capturing `actor_id`, `actor_type`, `action`, IP address, user agent, and full before/after JSON state snapshots.                                                                                                                                                                                                                                                                                                                                                                 |
| **Information Disclosure** | Scraping the entire staff roster and their bank VPAs; leaking cross-tenant data.                                    | - Staff VPAs are **never** returned in the public staff list.<br/>- VPA is only decrypted transiently during an individual, rate-limited tip intent (`POST /public/tips/intent`).<br/>- Strict tenant repository scoping + PostgreSQL RLS.                                                                                                                                                                                                                                                                                    |
| **Denial of Service**      | Flooding public endpoints (`/token/:token`, `/tips/intent`, `/leads`).                                              | - Redis-backed sliding-window rate limiters per IP and per waiter.<br/>- Cloudflare Turnstile / hCaptcha on lead forms.<br/>- Body size caps, HTTP parameter pollution protection (`hpp`), and timeout guards.                                                                                                                                                                                                                                                                                                                |
| **Elevation of Privilege** | A restaurant manager, waiter, or kitchen user accesses privileged owner routes, or an admin accesses portal routes. | - Least-privilege route RBAC (`RESTAURANT_OWNER_ROLES = ['admin', 'owner']`, `RESTAURANT_MANAGEMENT_ROLES = ['admin', 'owner', 'manager']`) enforced across all admin routes, blocking `waiter`/`kitchen` (`403 FORBIDDEN`) from Admin APIs.<br/>- Shift PIN brute-force lockout (`MAX_FAILED_LOGIN_ATTEMPTS`) and automatic Redis/DB session revocation on deactivation, demotion, or credential rotation.<br/>- Separate JWT secrets, audiences, and cookie paths for Admin (`/api/v1/admin`) vs Portal (`/api/v1/portal`). |

---

## 2. Security Controls Matrix

### Implemented & Architecture Controls

- [x] **Zero Money Custody**: Deep-link architecture eliminates financial aggregator licensing requirements and fund-handling risks.
- [x] **Column-Level VPA Encryption**: AES-256-GCM encryption with 12-byte IV and 16-byte authentication tag for all stored VPAs.
- [x] **Session Family Invalidation**: Refresh token reuse detection automatically invalidates the entire session family in Redis/Postgres.
- [x] **Multi-Tenancy Defense-in-Depth (`M7-T94`)**: Strict tenant scoping in Drizzle repositories backed by PostgreSQL `ENABLE` + `FORCE ROW LEVEL SECURITY` policies across all 15 tenant tables, `AsyncLocalStorage`-enforced `withTenantContext` (`set_config(..., true)` fail-closed isolation), audited `withSystemContext` for platform/pre-auth paths, and dedicated non-superuser `tiptable_app` DB role (`NOBYPASSRLS`).
- [x] **Multi-Role Restaurant RBAC & Shift PIN Auth (`M8-T03`)**: Tenant-scoped multi-role `restaurant_users` (`admin`/`owner`, `manager`, `waiter`, `kitchen`), route-level `requireRole(...)` enforcement (`waiter`/`kitchen` blocked from Admin APIs; `manager` blocked from `/users`, `/audit`, `/admin/billing/*`, and `/impersonation-requests/*/respond`), Argon2id 4–6 digit shift PIN hashing with brute-force lockout, last-admin/self-lockout protection, and immediate session revocation on deactivation, demotion, or password/PIN reset.
- [x] **Menu Catalog RLS & Sanitized Image Upload Pipeline (`M8-T04`)**: All 6 menu/inventory tables protected by `FORCE ROW LEVEL SECURITY`; multipart dish media endpoint inspects raster magic bytes (rejecting SVG/HTML), strips EXIF metadata & re-encodes to WebP via `sharp`, enforces 5 MB size cap, and streams cleanly with `X-Content-Type-Options: nosniff`.
- [x] **Table Sessions & Waiter Call Hardening (`M8-T05`)**: `table_sessions` and `waiter_calls` protected by `FORCE ROW LEVEL SECURITY`, partial unique live-session index (`uq_table_sessions_one_live_per_table`), public rate limiting + call deduplication against spam, `ordering` module entitlement enforcement, and `RESTAURANT_FLOOR_ROLES` scoping.
- [x] **Transactional Ordering Engine, Idempotency & Stock Atomicity (`M9-T01`)**: `orders`, `order_items`, and `order_payments` protected by `FORCE ROW LEVEL SECURITY`; zero client price trust (server-side paise & GST recomputation), SHA-256 request-hash validation on idempotency keys (`uq_orders_tenant_idempotency`), sorted row locks preventing inventory over-selling, `kitchen` RBAC constrained strictly to `preparing`/`ready` KDS updates, and strict QR token table scoping on public order reads.
- [x] **Online Payment Gateway & Webhook Security (`M9-T02`)**: Timing-safe HMAC-SHA256 verification (`crypto.timingSafeEqual`) over `order_id|payment_id` Checkout callbacks and exact raw request bytes (`req.rawBody`) for Razorpay webhooks, replay deduplication via `payment_webhook_events` (`FORCE ROW LEVEL SECURITY`), server-side amount/currency tampering verification, fail-closed `503 PAYMENT_GATEWAY_NOT_CONFIGURED` when secrets are absent, and zero key secret leakage in public payloads.
- [x] **Tenant-Isolated Socket.IO Real-Time Bus (`M10-T01`)**: Fail-closed WebSocket handshake authentication validating `admin`-realm JWTs (including impersonation revocation checks, `RESTAURANT_ORDER_VIEW_ROLES`, active subscription, and `ordering` module access) or table-specific `ordering` QR tokens; strict `restaurant:<id>` and `diner:table:<restaurantId>:<tableId>` room isolation rejecting cross-tenant `room:join` / `auth:refresh` attempts with audit/counter telemetry, plus stripping staff actor IDs from diner broadcasts.
- [x] **No Customer PII**: Zero customer accounts, zero phone/email collection, zero banking credentials stored.
- [x] **Media & Review Link Hardening**: Strictly validates `https:` Google review domains and safe raster media URLs (`svg+xml` / `javascript:` blocked).
- [x] **HTTP Security Headers**: Strict Content-Security-Policy (CSP), HSTS, `no-sniff`, `frame-ancestors 'none'`, and stripped `X-Powered-By`.
- [x] **CSRF & Impersonation Hardening (`M7-T93`)**: Cryptographic double-submit CSRF verification (`x-csrf-token` header + `tiptable_csrf` cookie), account lockout after failed attempts, Redis/DB impersonation session revocation, consent gating, SSRF hop/IP blocking on Maps shortlinks, and origin-checked `postMessage` token handoff.
- [x] **Strict CORS & Origin Whitelisting**: Explicit origin checking driven by validated environment config.
- [x] **Automated Secret Scanning**: Pre-commit hooks and GitHub Actions CI pipelines scanning with `gitleaks`.

### Controls Pending Implementation in Subsequent Tasks

- [ ] **Portal MFA**: TOTP MFA login enforcement and setup UI on Company Portal.
- [ ] **M3**: Waiter VPA change approval cooling-off period.
- [ ] **M5**: Enforce mandatory Cloudflare Turnstile secret key verification in production lead intake.
- [ ] **M6**: Automated dependency vulnerability scanning in CI (`pnpm audit`).

---

## 3. India DPDP Act (2023) Compliance

TipTable is engineered to comply fully with India's **Digital Personal Data Protection Act, 2023 (DPDP)**:

1. **Waitstaff Data Consent**:
   - Waitstaff display names, photos, and VPAs constitute personal data.
   - When an admin adds a staff member, the system mandates recording an explicit consent timestamp (`consent_recorded_at`).
   - Staff have the right to request deletion; upon deletion, staff records are soft-deleted, photos purged from storage, and VPAs cleared.
2. **Customer Data Minimization**:
   - Diners scanning QR codes remain completely anonymous for ordering, table calls, and tipping unless they explicitly opt in to the venue's **Loyalty & Perks** program (`ordering` module required).
   - Opt-in loyalty enrollment mandates an explicit DPDP Act 2023 consent checkbox (`dpdp_consent_recorded_at`, `dpdp_consent_version`, HMAC-hashed IP) before issuing an OTP challenge. Diner phone numbers are AES-256-GCM encrypted at rest, indexed per-tenant via keyed HMAC-SHA256 (`restaurant_id + normalizedPhone` to forbid cross-restaurant correlation), and removable on demand via self-service `DELETE /public/loyalty/me`.
   - Tip intents record only timestamp, waiter ID, amount, and coarse device metadata (OS and browser family). No IP addresses or fingerprint hashes are persisted in `tip_intents`.
3. **Data Retention & Pruning**:
   - `tip_intents` and `page_events` are retained for a rolling 180 days for analytics and then aggregated into monthly rollups. Raw records older than 180 days are pruned by background jobs.
   - `audit_logs` are retained for 3 years for regulatory compliance.

---

## 4. Incident Response Checklist

In the event of a suspected security event (e.g. credential compromise, rogue VPA change, or scraping spike):

1. **Triage & Containment**:
   - If an admin account is compromised: revoke all sessions immediately via Portal (`POST /portal/restaurants/:id/sessions/revoke-all`).
   - If a waiter VPA was tampered with: deactivate the staff member immediately (`PATCH /admin/staff/:id { is_active: false }`).
   - If a QR code is compromised or vandalized: rotate the QR token immediately (`POST /admin/qr/rotate`). The old token becomes instantly invalid.
2. **Investigation**:
   - Inspect `audit_logs` filtering by `restaurant_id` and action types (`STAFF_VPA_UPDATED`, `QR_ROTATED`, `LOGIN_FAILED`).
   - Review Pino structured error logs in Sentry / stdout correlating with `request_id`.
3. **Remediation & Notification**:
   - If encryption keys are exposed: trigger the master key re-encryption job (documented in `docs/RUNBOOK.md`).
   - Notify affected restaurant owners within 24 hours in accordance with DPDP breach disclosure norms.

---

## 4. Enterprise OWASP Top-10, Live RLS Catalog & Verification Audit (`M12-T03`)

As part of `M12-T03`, all security invariants and defense-in-depth layers were audited against the live PostgreSQL schema, API router suite, `k6` load scripts, and headless Chromium Playwright / `@axe-core/playwright` E2E checks:

1. **PostgreSQL Row-Level Security Catalog Verification (`pg_class` + `pg_policies`)**:
   - Audited all 40 base tables in PostgreSQL schema `public`: all 33 tables carrying `restaurant_id` (including newly added `restaurant_group_memberships` in `0017_majestic_gorgon.sql`) plus root `restaurants` (`34` tables total) actively enforce `relrowsecurity = true`, `relforcerowsecurity = true`, and a non-empty `pg_policies` (`tenant_isolation_policy`) rule. Only strictly non-tenant global catalogs/directories (`billing_plans`, `billing_duration_discounts`, `module_catalog`, `platform_users`, `leads`, and `restaurant_groups`) operate without RLS.
2. **OWASP Top-10 Automated Integration Coverage (`apps/api/tests/enterpriseSecurityAudit.test.ts`)**:
   - **A01 Broken Access Control**: Cross-realm JWT isolation across `admin`, `portal`, and `diner` realms (`401`), cross-tenant diner loyalty rejection (`403`), cross-tenant admin route blocking (`403`), portal `support` role restriction on `POST /portal/restaurants/:id/group-link` (`403`), and impersonation blocking on privileged `/admin/auth/switch-branch` (`403`).
   - **A02/A05 Cryptographic Storage & Security Headers**: Helmet CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), HSTS, `X-Frame-Options: DENY`, `nosniff`, `X-Powered-By` stripped; zero ciphertext or VPA exposure on `GET /public/restaurants/:id/staff`; unique random IVs and tampered auth-tag rejection on `encryptVpa` / `decryptVpa`.
   - **A03/A04/A08 Validation, Anti-Tamper & CSRF/Webhooks**: RFC 7807 `application/problem+json` error sanitization on invalid UUID params without SQL state or stack leakage; fail-closed unconfigured webhook secret (`503`) + invalid HMAC-SHA256 Razorpay webhook rejection (`403 INVALID_WEBHOOK_SIGNATURE`); strict Zod stripping of client-supplied monetary overrides on `PlacePublicOrderSchema`; double-submit CSRF cookie/header enforcement on authenticated browser mutations.
3. **Production Dependency Audit (`pnpm audit --prod`)**:
   - Initially reported `8` advisories (`4 moderate`, `4 high`, `0 critical`) in `drizzle-orm <0.45.2`, `zod <4.6.6`, `ws <8.23.0`, `react-router <7.18.3`, and `i18next <26.3.4`.
   - **Remediated in `M13-T01`**: Upgraded to `drizzle-orm@^0.45.4`, `drizzle-kit@^0.31.11`, `zod@^4.6.7`, `react-router-dom@^7.18.7`, `i18next@^27.2.11`, `react-i18next@^18.0.3`, and `ws` override `^8.23.1` (`pnpm-workspace.yaml`). Re-running `pnpm audit --prod` reports **`No known vulnerabilities found`** (`0` critical, `0` high, `0` moderate).
4. **WCAG 2.1 AA Accessibility & Load Script Validation**:
   - Validated `load-tests/ordering-and-branches.js`, `smoke-test.js`, and `public-endpoints.js` via `k6 inspect`.
   - Executed all 11 Playwright E2E & `@axe-core/playwright` accessibility checks in headless Chromium (`pnpm test:e2e`), remediating critical `button-name` missing `aria-label` controls (landing billing switch, portal password toggle) and serious `color-contrast` violations across landing and admin/portal login screens.
