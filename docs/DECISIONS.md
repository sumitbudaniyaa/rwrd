# Architectural Decision Records (ADRs)

This document records the architectural and design decisions made for **TipTable**, their context, evaluated alternatives, and consequences.

---

## ADR-001: Monorepo Architecture with pnpm Workspaces

- **Status**: Accepted
- **Date**: 2026-11-05
- **Context**:
  The TipTable platform includes 4 client frontends (Customer, Restaurant Admin, Company Portal, Landing) and 1 API backend, along with shared Zod schemas, UI components, and TypeScript configurations. Managing multiple repositories would cause schema drift, duplicated code, and fragmented CI.
- **Alternatives Considered**:
  1. _Polyrepo (separate Git repo per app/package)_: High overhead in synchronizing Zod schemas and publishing internal npm packages.
  2. _npm / yarn workspaces_: Slower dependency resolution and less reliable symlink deduplication than pnpm.
  3. _Nx / Turborepo_: Added configuration complexity for early-stage development; pnpm workspaces provide native workspace filtering (`pnpm --filter`) with minimal boilerplate.
- **Decision**:
  Adopt **pnpm workspaces** in a single monorepo (`apps/api`, `apps/customer`, `apps/admin`, `apps/portal`, `apps/landing`, `packages/shared`, `packages/ui`, `packages/config`).
- **Consequences**:
  - Positive: Instant sharing of Zod validation schemas and TypeScript types between client and server.
  - Positive: Atomic cross-app commits and unified CI/CD pipelines.
  - Negative: Requires disciplined workspace boundaries to avoid inadvertent coupling between unrelated apps.

---

## ADR-002: Direct UPI Deep-Linking Without Intermediary Custody of Funds

- **Status**: Accepted
- **Date**: 2026-11-05
- **Context**:
  TipTable enables diners to tip restaurant staff directly. In India, handling third-party funds requires Reserve Bank of India (RBI) Payment Aggregator (PA) licensing, nodal accounts, escrow management, and complex KYC obligations.
- **Alternatives Considered**:
  1. _Integrated Payment Gateway (Razorpay / Cashfree / Stripe)_: High transaction fees (1.5% - 2.5%), regulatory PA liability, delayed payouts to staff, and payout escrow management.
  2. _Direct UPI Deep-Linking (`upi://pay`)_: Zero transaction fees for diners and staff, zero platform custody, instantaneous money transfer from diner bank account to waiter bank account.
- **Decision**:
  Generate standardized UPI deep links (`upi://pay?pa=<VPA>&pn=<name>&am=<amount>&cu=INR&tn=<note>`) delivered via a rate-limited intent API (`POST /api/v1/public/tips/intent`). The diner's native UPI app handles authentication and settlement. TipTable never holds or touches the money.
- **Consequences**:
  - Positive: Zero financial liability or regulatory licensing required.
  - Positive: Zero payment processing fees deducted from staff tips.
  - Negative: TipTable cannot automatically verify if a transaction was completed or failed in the diner's bank app. The UI must clearly label metrics as "Tips initiated", never "Tips received".

---

## ADR-003: UI Motion Framework (beUI) & Iconography (Hugeicons)

- **Status**: Accepted
- **Date**: 2026-11-05
- **Context**:
  The restaurant admin and company portal require a clean, minimal design aesthetic (pure white background, single accent color, light solid tints, generous whitespace, zero heavy shadows or gradients) with polished micro-interactions and accessible motion.
- **Alternatives Considered**:
  1. _shadcn/ui + Lucide_: Functional, but lacks specialized motion primitives and spring physics.
  2. _Ant Design / MUI_: Heavy runtime bundles, rigid styling conventions that clash with custom minimal design tokens.
  3. _beUI (`https://beui.dev`) + `@hugeicons/react`_: Built on React + Tailwind CSS + `motion` (`motion/react`), provides accessible reduced-motion support, spring tokens, and clean rounded stroke icons.
- **Decision**:
  Standardize on **beUI** motion primitives and `@hugeicons/react` (`@hugeicons/core-free-icons`, Stroke Rounded style) across all apps via `@tiptable/ui`.
- **Consequences**:
  - Positive: Consistent motion tokens, spring physics, and accessible keyboard/screen reader navigation.
  - Positive: Complete type safety and tree-shakeable SVG icons.
  - Negative: Requires maintaining vendored beUI primitives within the monorepo.

---

## ADR-004: Redis for Rate Limiting & BullMQ Async Queue

- **Status**: Accepted
- **Date**: 2026-11-05
- **Context**:
  The public endpoints (`/token/:token`, `/staff`, `/tips/intent`) are exposed to the public internet and must resist abuse, automated scraping of staff VPAs, and DDoS spikes. Additionally, asynchronous tasks (email digests, CSV exports, billing reminders) require dependable background execution.
- **Alternatives Considered**:
  1. _In-memory rate limiting + node-cron_: Fails in multi-process/multi-instance deployments.
  2. _pg-boss (PostgreSQL-based queue)_: Avoids Redis dependency, but adds locking load to the primary relational database and does not provide atomic sliding-window rate limiting.
  3. _Redis 7 (rate-limit-redis + BullMQ)_: Sub-millisecond atomic counter increments, distributed sliding-window rate limiting, and robust job queueing with retry semantics.
- **Decision**:
  Deploy **Redis 7** as the shared memory store for rate limiting (`rate-limit-redis`), JWT refresh token family revocation, and BullMQ worker queues.
- **Consequences**:
  - Positive: Reliable distributed rate limiting across API replicas.
  - Positive: Dedicated background worker execution without database lock contention.
  - Negative: Requires running and monitoring a Redis service in local Docker and production.

---

## ADR-005: AES-256-GCM Column-Level Encryption for Waiter VPAs

- **Status**: Accepted
- **Date**: 2026-11-05
- **Context**:
  Virtual Payment Addresses (VPAs) represent financial handles tied to staff bank accounts. Leaking a database dump or unauthorized SQL access must not expose raw financial addresses.
- **Alternatives Considered**:
  1. _Plaintext in DB with TLS in transit_: Inadequate if the database backup or replica is compromised.
  2. _Asymmetric encryption (RSA)_: Slower performance and higher ciphertext size without operational benefits for internal service decryption.
  3. _Symmetric AES-256-GCM with authentication tag_: Industry gold standard for authenticated encryption at rest. Protects confidentiality and detects tampering.
- **Decision**:
  Encrypt all `vpa` values in PostgreSQL at the application layer using **AES-256-GCM** before writing to disk. The initialization vector (IV) and authentication tag are stored alongside the ciphertext. Decryption keys are loaded strictly from validated environment variables with key rotation support.
- **Consequences**:
  - Positive: Absolute data protection for waitstaff financial identifiers at rest.
  - Negative: Cannot perform arbitrary SQL `LIKE` queries on raw VPAs in the database; search must be indexed via HMAC blind indexes if ever needed.

---

## ADR-006: Self-Hosted Customer Typography (Newsreader & Inter)

- **Status**: Accepted
- **Date**: 2026-11-05
- **Context**:
  The customer greeting ("You are here for...") requires a warm, sophisticated serif matching Claude's aesthetic. Google Fonts CDN calls cause layout shifts (CLS), inject external tracking cookies/requests, and fail when connections are spotty.
- **Alternatives Considered**:
  1. _Google Fonts CDN runtime link_: Adds 150-300ms DNS/TLS handshake delay on mobile 4G networks; privacy leak.
  2. _System serif (`Times New Roman`, `Georgia`)_: Inconsistent rendering across Android and iOS devices.
  3. _Self-hosted Newsreader WOFF2_: Zero runtime external dependencies, fast preloading, consistent cross-device typographic quality.
- **Decision**:
  Bundle self-hosted **Newsreader** WOFF2 files directly in `apps/customer/public/fonts/` with CSS `@font-face` declarations using `font-display: swap`. Use system/self-hosted **Inter** for all sans-serif UI copy.
- **Consequences**:
  - Positive: Eliminates external third-party requests, guarantees privacy compliance, and achieves Lighthouse performance 95+.
  - Negative: Adds ~60KB to initial static asset distribution.

---

## ADR-007: Separation of Auth Realms (Restaurant Admin vs Company Portal)

- **Status**: Accepted
- **Date**: 2026-11-05
- **Context**:
  TipTable has two privileged interfaces: the Restaurant Admin App (used by external restaurant owners and managers) and the Company Portal (used by internal platform staff, support, and super admins). Conflating user tables or JWT secrets presents an enormous privilege escalation risk.
- **Alternatives Considered**:
  1. _Single `users` table with a `role` column_: High risk of horizontal or vertical privilege escalation due to programming oversights in RBAC middleware.
  2. _Completely separate databases_: Operational overhead and unnecessary data fragmentation.
  3. _Dedicated database entities and separate auth realms_: Distinct tables (`restaurant_users` vs `platform_users`), distinct JWT secrets/audiences, distinct session stores, and isolated cookie paths.
- **Decision**:
  Implement two distinct authentication realms in the API (`/api/v1/auth/admin` vs `/api/v1/auth/portal`) with separate database tables, separate JWT secrets/audiences, and mandatory TOTP MFA for platform staff.
- **Consequences**:
  - Positive: Complete isolation between internal operators and external customers.
  - Positive: Support impersonation is modeled cleanly as an explicit, auditable delegation session.

---

## ADR-008: UPI App Fallback & Browser Visibility Return Detection

- **Status**: Accepted
- **Date**: 2026-11-05
- **Context**:
  When a diner taps "Spread happiness", the browser opens a native UPI application via `upi://` URI scheme. The diner will either complete or cancel the payment, then switch back to the browser.
- **Alternatives Considered**:
  1. _Polling backend for payment completion_: Impossible because UPI deep links settle outside our infrastructure without webhook callbacks.
  2. _Blind static delay/timer_: Poor UX; may fire before the user even opens their UPI app.
  3. _Page visibility and `pageshow` event listeners with sessionStorage_: When the browser switches back into focus after the deep link trigger, the event listener detects the return and transitions the customer view to the "You came so far" screen.
- **Decision**:
  Track deep link activation in `sessionStorage`. Register both `visibilitychange` and `pageshow` listeners to reliably detect when the diner returns to the customer app, displaying the thank-you screen and the Google review prompt. Include a copy-to-clipboard VPA fallback for devices without registered UPI apps.
- **Consequences**:
  - Positive: Seamless post-payment transition without fragile polling.
  - Negative: Cannot know if the diner paid or cancelled; copy must graciously say "Thank you for spreading happiness" and "Don't forget to review us".

---

## ADR-009: Single Restaurant Admin Model & Elimination of Multi-Login Roles

- **Status**: Accepted
- **Date**: 2026-11-07
- **Context**:
  Previously, the restaurant tier supported multiple accounts per restaurant with split roles (`owner` vs `manager`). In practice, restaurants operate with a single designated administrator, and managing multiple logins introduced friction, role conflict, and security footprint without added value.
- **Alternatives Considered**:
  1. _Retain multi-user schema with permissions matrix_: Unnecessary complexity for SMB restaurants.
  2. _Enforce single admin at DB layer with `UNIQUE(restaurant_id)`_: Enforces at the database engine level that each restaurant can have strictly one administrator account.
- **Decision**:
  Add `UNIQUE(restaurant_id)` constraint on `restaurant_users`, replace `owner`/`manager` roles with a unified `admin` role, and grant full settings/staff/QR control to this single admin account.
- **Consequences**:
  - Positive: Drastically simplified RBAC logic and data integrity. Zero ambiguity in restaurant ownership.
  - Positive: Clean self-service onboarding provisioning 1 restaurant and 1 admin user atomically.

---

## ADR-010: 100% Anonymous Diner Tipping Architecture

- **Status**: Accepted
- **Date**: 2026-11-07
- **Context**:
  To protect consumer privacy and eliminate regulatory friction under the Digital Personal Data Protection (DPDP) Act, diners tipping restaurant staff must not be required to authenticate, provide their name, phone, or email.
- **Alternatives Considered**:
  1. _Optional diner phone/name for digital receipt via SMS/WhatsApp_: Requires SMS gateway integration, PII storage, consent management, and data breach liability.
  2. _100% Anonymous flow_: Diner scans QR, selects staff, selects tip amount, and triggers native UPI app. Zero personal data stored in `tip_intents`.
- **Decision**:
  Enforce 100% anonymous diner flow across customer frontend and backend database schemas. Only coarse client environment metadata (device OS/browser) is recorded strictly for rate limiting and fraud deterrence.
- **Consequences**:
  - Positive: Zero PII storage; complete immunity from customer data breach liability.
  - Positive: Frictionless, fastest checkout experience (< 5 seconds to initiate tip).

---

## ADR-011: beUI Motion Date Range Picker & Authentic Liquid-Morph Menu Architecture

- **Status**: Accepted
- **Date**: 2026-11-07 (Updated 2026-11-07)
- **Context**:
  The restaurant admin portal requires high aesthetic refinement and tactile physical feedback for core touchpoints: the persistent bottom floating navigation menu trigger, and date-range telemetry filtering in the analytics dashboard. Static buttons and native browser `<input type="date">` controls introduce jarring cross-browser style inconsistencies, lack spring physics, and degrade the premium feel.
- **Alternatives Considered**:
  1. _Standard CSS glow/hover states & native date inputs_: Functional but basic; native `<input type="date">` displays disparate system picker dialogs across Safari/Chrome/Firefox with no range context or month slide transitions.
  2. _Heavy third-party UI libraries (e.g. Mantine, MUI, AntD)_: Introduce bundle bloat, styling collisions with Tailwind v4, and rigid DOM structures.
  3. _WebGL Chromatic Shader buttons_: High-end GPU-computed shaders; however, experimental WebGL shaders add unnecessary canvas initialization overhead, risk non-uniform hardware performance, and drift from TipTable's signature brand yellow identity.
  4. _Authentic Framer Motion Liquid Morph with Yellow `#FFE862` Surface & beUI Date Range Picker_:
     - **Liquid Morph Menu**: Lightweight Framer Motion pill (145px $\rightarrow$ 290px), expanding dark circular backdrop (`#242424`), inverted leading hamburger placement, and `SharedLayoutBg` gliding hover motion.
     - **beUI DateRangePicker**: Composable popover calendar (`DateRangePickerDropdown`, `MorphPopover`, `DateRangePickerCalendar`) with month slide motion, year jump grid, and accessibility keyboard navigation.
- **Decision**:
  Adopt the authentic Framer Motion liquid-morphing menu with the signature yellow palette and inverted leading hamburger placement, avoiding heavy WebGL shaders. Vendor the beUI DateRangePicker into `apps/admin/src/components/motion/date-range-picker/`.
- **Consequences**:
  - Positive: Authentic TipTable brand identity with fluid, native DOM spring animations and zero canvas overhead.
  - Positive: Consistent custom date range selection across all browsers with immediate telemetry query updates.
  - Positive: Headless tests and lightweight devices run at 100% reliability without mock canvas dependencies.

---

## ADR-012: PostgreSQL FORCE ROW LEVEL SECURITY with AsyncLocalStorage Transaction Context

- **Status**: Accepted
- **Date**: 2026-11-26
- **Context**:
  Application-level `WHERE restaurant_id = :tenant_id` scoping in Drizzle repositories protects normal flows, but a forgotten filter or raw join in a route/service could risk leaking cross-tenant records if PostgreSQL does not independently reject cross-tenant reads and writes. Meanwhile, Company Portal endpoints, authentication credential lookups by email, and public opaque QR token resolution must look up or aggregate across tenants cleanly before/outside a single-tenant context without breaking existing connection pooling (`postgres.js`) or unit test suites.
- **Alternatives Considered**:
  1. _Separate PostgreSQL database/schema per tenant_: Excessive operational migration and connection pool overhead for thousands of small/medium restaurants.
  2. _Session-level `SET app.current_restaurant_id` without `AsyncLocalStorage` transaction scoping_: Risks leaking tenant context across HTTP requests sharing a `postgres.js` pool connection if an error interrupts cleanup.
  3. _Transaction-local `set_config(..., true)` + `FORCE ROW LEVEL SECURITY` + `AsyncLocalStorage` (`withTenantContext` / `withSystemContext`)_:
     - Every tenant query executes inside a transaction setting `app.rls_bypass = 'off'` and `app.current_restaurant_id` locally (`is_local = true`), automatically cleared on `COMMIT`/`ROLLBACK`.
     - Explicit `withSystemContext(reason, ...)` handles pre-auth, public opaque QR lookups, and platform control-plane queries, and throws `ForbiddenError` if called inside an active tenant transaction.
     - Dedicated `tiptable_app` (`NOSUPERUSER`, `NOBYPASSRLS`) database role ensures PostgreSQL enforces `FORCE ROW LEVEL SECURITY` at runtime.
- **Decision**:
  Enable `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on all 15 tenant tables (`0007_enable_force_rls.sql`), enforce transaction-local context switching via `AsyncLocalStorage` in `apps/api/src/db/rls.ts`, and wrap all tenant repositories, services, and direct DB route blocks.
- **Consequences**:
  - Positive: Pooled connections can never leak tenant context across requests; unset contexts fail closed (0 rows returned, `SQLSTATE 42501` on cross-tenant writes).
  - Positive: Nested same-tenant operations reuse a single transaction via `AsyncLocalStorage`, while mismatched cross-tenant switches throw `ForbiddenError` before reaching PostgreSQL.
  - Trade-off: Runtime database connections in production must use a non-superuser role inheriting `tiptable_app` (migrations run with table-owner privileges), and pre-auth/portal paths must explicitly declare `withSystemContext`.

---

## ADR-013: Per-Restaurant Keyed HMAC & DPDP Opt-In Isolation for Diner Loyalty (`M12-T01`)

- **Status**: Accepted
- **Date**: 2026-12-07
- **Context**:
  Enabling repeat-diner loyalty balances and synced dish favorites across QR visits requires phone-based identity verification via OTP while preserving India DPDP Act 2023 data minimization, strict multi-tenant isolation, and frictionless anonymous dining.
- **Decision**:
  1. Require explicit opt-in consent (`consentAccepted === true` with `dpdp-loyalty-v1`) before creating any `diner_otp_challenges` row or sending an SMS code.
  2. Scope diner profiles strictly per tenant (`UNIQUE(restaurant_id, phone_hash)`) using keyed HMAC-SHA256 over `restaurantId + normalizedPhone` paired with AES-256-GCM ciphertext columns (`phone_ciphertext`, `phone_iv`, `phone_tag`) and masked display numbers (`phone_masked`).
  3. Store guest dish favorites locally in `localStorage` before OTP sign-in and merge into `diner_favorites` only after consent + OTP verification.
  4. Award spend + menu-item points strictly upon settlement (`paymentStatus === 'paid'`) via idempotent unique ledger keys `(order_id, entry_type)` and automatically claw back/refund points on order cancellation or webhook refunds.
- **Consequences**:
  - Positive: Diners visiting multiple venues can never be correlated across restaurants even by database administrators querying blind phone hashes.
  - Positive: Self-service DPDP erasure permanently wipes personal identifiers, favorites, and OTP challenges while keeping anonymous GST order accounting intact.
  - Trade-off: Points earned at Restaurant A are intentionally non-transferable to Restaurant B.

---

## ADR-014: Zod v4 `.guid()` Compatibility & Isolated E2E Preview Ports (`M13-T01`)

- **Status**: Accepted
- **Date**: 2026-12-07
- **Context**:
  Upgrading `zod` from `3.x` to `4.6.7` introduced strict RFC 4122/9562 version-and-variant bit checking inside `z.string().uuid()`. However, PostgreSQL's `uuid` type, existing seed helpers, and deterministic test fixtures accept standard 8-4-4-4-12 hexadecimal identifiers (`11111111-1111-1111-1111-111111111111`, `00000000-0000-0000-0000-000000000001`). Additionally, pnpm v12 ignores `"pnpm.overrides"` in `package.json` in favor of `pnpm-workspace.yaml`, and React Router v7 removes v6 `<BrowserRouter future={{ ... }}>` transition flags.
- **Decision**:
  1. Standardize UUID request/schema validators across `@tiptable/shared` and `apps/api/src/routes/` on Zod v4 `z.string().guid(...)`, matching PostgreSQL's 32-hex 8-4-4-4-12 syntax while rejecting invalid strings (`400`/`422`).
  2. Enforce transitive `ws: '^8.23.1'` in `pnpm-workspace.yaml` `overrides` so `socket.io-client` cannot pull vulnerable `<8.23.0` builds.
  3. Serve Playwright E2E `vite preview` servers on dedicated ports (`4100`–`4103`) so automated browser suites never collide with local developer HMR servers running on `3000`–`3003`.
- **Consequences**:
  - Positive: Clears all 8 `pnpm audit --prod` advisories (`0` vulnerabilities remaining) with zero breaking changes to seeded PostgreSQL UUIDs or frontend routing.
