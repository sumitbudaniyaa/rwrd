# glup System Architecture

This document provides a comprehensive architectural blueprint for **glup (`glup.in`)**, a multi-tenant hospitality SaaS platform empowering restaurants with zero-commission direct-to-waiter UPI tipping, un-gated Google reviews, and modular QR self-ordering, Waiter POS, and Kitchen Display (KDS) workflows.

---

## 1. System Overview

glup is organized as a unified monorepo with client applications (`apps/customer`, `apps/admin`, `apps/portal`, `apps/landing`, `apps/waiter`, `apps/kitchen`), 1 core API service, and 3 shared internal packages.

```mermaid
graph TD
    subgraph Clients["Front-End Applications"]
        CUST["Customer App (apps/customer)<br/>Mobile-first 375px, No Auth, QR-driven"]
        ADMIN["Restaurant Admin (apps/admin)<br/>Owner & Manager Portal, beUI + Hugeicons"]
        PORTAL["Company Portal (apps/portal)<br/>Platform Staff, Super Admin, Support"]
        LANDING["Public Landing (apps/landing)<br/>SEO-ready, Lead Capture, Turnstile/hCaptcha"]
    end

    subgraph Core["Core Backend & Shared Services"]
        API["Backend API (apps/api)<br/>Express + TypeScript (Strict), RFC 7807"]
        SHARED["@tiptable/shared<br/>Zod Schemas, Domain Types, DTOs, UPI Utils"]
        UI["@tiptable/ui<br/>beUI Motion Tokens, Hugeicons, CSS Tokens"]
        CFG["@tiptable/config<br/>ESLint, TSConfig, Prettier, Tailwind Presets"]
    end

    subgraph Data["Data & Infrastructure"]
        PG[("PostgreSQL 16<br/>Drizzle ORM, RLS Defense-in-Depth")]
        REDIS[("Redis 7<br/>Rate Limiting, Sessions, BullMQ")]
        S3[("S3 / MinIO<br/>Encrypted Staff Media, Signed URLs")]
    end

    subgraph External["External Ecosystem"]
        UPI["Diner UPI Apps<br/>(GPay, PhonePe, Paytm, BHIM)"]
        GOOGLE["Google Business Profile<br/>(Write Review URL)"]
    end

    CUST -->|"HTTPS REST (Rate Limited)"| API
    ADMIN -->|"HTTPS REST (JWT + Cookie)"| API
    PORTAL -->|"HTTPS REST (JWT + MFA + IP Allowlist)"| API
    LANDING -->|"Lead Submission"| API

    CUST -.->|"Deep link: upi://pay"| UPI
    CUST -.->|"Direct Navigation"| GOOGLE

    API --> PG
    API --> REDIS
    API --> S3

    CUST -.-> SHARED
    ADMIN -.-> SHARED
    ADMIN -.-> UI
    PORTAL -.-> SHARED
    PORTAL -.-> UI
    LANDING -.-> SHARED
```

---

## 2. Monorepo Structure

We use `pnpm` workspaces configured with strict package boundaries:

```text
rwrd/
├── apps/
│   ├── api/               # Express REST API (/api/v1)
│   ├── customer/          # Public diner flow (375px mobile-first)
│   ├── admin/             # Restaurant management portal (beUI + Hugeicons)
│   ├── portal/            # Platform internal management (Super Admin / Support)
│   ├── waiter/            # Waiter floor map, POS ordering & counter billing
│   ├── kitchen/           # Kitchen Display System (KDS) lanes, SLA timers & Quick-86
│   └── landing/           # Public marketing & lead generation site
├── packages/
│   ├── shared/            # Shared Zod schemas, types, DTO contracts, UPI generators
│   ├── ui/                # Shared beUI motion components, design tokens, Hugeicons
│   └── config/            # Shared linting, formatting, and TypeScript configurations
├── docs/                  # Architecture, decisions, runbooks, schemas, security
└── docker-compose.yml     # Local infrastructure (Postgres, Redis, MinIO, API)
```

---

## 3. Detailed Data & Transaction Flows

### 3.1 Customer Scan to UPI Deep Link Flow

The customer flow never handles money directly. The backend validates the restaurant token, verifies the selected staff member, logs the tip intent, and provides a formatted UPI deep link.

```mermaid
sequenceDiagram
    autonumber
    actor Diner
    participant Browser as Diner Browser (375px)
    participant API as TipTable API (/api/v1)
    participant DB as PostgreSQL
    participant Redis as Redis Cache
    actor UPIApp as UPI App (GPay/PhonePe)
    participant Google as Google Review

    Diner->>Browser: Scans Table QR Code
    Browser->>API: GET /public/restaurants/token/:token
    API->>DB: Query active restaurant and table context
    DB-->>API: Restaurant details & theme
    API-->>Browser: 200 OK (Name, Logo, Review URL, Tip Presets)

    Diner->>Browser: Selects "Make the people who fed you happy"
    Browser->>API: GET /public/restaurants/:id/staff
    API->>DB: Query active staff (photo, display name, role)
    DB-->>API: Active staff list (VPAs excluded)
    API-->>Browser: 200 OK (Render Staff Grid)

    Diner->>Browser: Selects Staff + Selects Amount (e.g., ₹50)
    Diner->>Browser: Clicks "Spread happiness"
    Browser->>API: POST /public/tips/intent (staff_id, amount, restaurant_token)
    Note over API,Redis: Check rate limits per IP & per waiter
    API->>DB: Fetch staff record & decrypt VPA (AES-256-GCM)
    API->>DB: Insert record into tip_intents (status: initiated)
    API-->>Browser: 201 Created { upiLink: "upi://pay?pa=...&pn=...&am=50&cu=INR" }

    Browser->>UPIApp: window.location.href = upiLink
    Note over Browser: Page visibility event listener registered
    Diner->>UPIApp: Completes payment in UPI app
    Diner->>Browser: Returns to browser window
    Note over Browser: Detect return via pageshow / visibilitychange
    Browser->>Browser: Render "You came so far" Screen
    Diner->>Google: Clicks "Review us" -> Direct to Google Review URL
```

### 3.2 Staff VPA Onboarding & Encryption Flow

Waitstaff Virtual Payment Addresses (VPAs) are sensitive financial identifiers. They must be validated for proper format, encrypted at rest using AES-256-GCM, and protected against accidental typos or scrapers.

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Restaurant Owner/Manager
    participant UI as Admin Dashboard
    participant API as TipTable API (/api/v1/admin)
    participant Crypto as Encryption Service
    participant DB as PostgreSQL
    participant Audit as Audit Log Service

    Admin->>UI: Uploads waiter photo & enters VPA (or scans waiter UPI QR)
    UI->>UI: Parse "pa=" parameter from QR & validate VPA regex
    Admin->>UI: Confirms staff creation
    UI->>API: POST /admin/staff (Multipart / JSON payload)
    API->>API: Validate input with Zod schema
    API->>API: Sanitize photo with sharp (strip EXIF, resize to 400x400)
    API->>Crypto: Encrypt VPA with AES-256-GCM (Tenant/Master Key)
    Crypto-->>API: { ciphertext, iv, authTag }
    API->>DB: INSERT INTO staff (restaurant_id, name, vpa_encrypted, photo_url)
    API->>Audit: Record action (action: "STAFF_CREATED", actor: user_id)
    API-->>UI: 201 Created (Staff DTO without raw VPA)
```

---

## 4. Backend Layered Architecture

To ensure strict separation of concerns, testability, and enterprise maintainability, `apps/api` adheres strictly to this structure:

```text
┌────────────────────────────────────────────────────────┐
│                     HTTP Routes                        │
│   (/api/v1/public, /api/v1/admin, /api/v1/portal)      │
│   - Route-level rate limiting (Redis)                  │
│   - Authentication & RBAC middleware                   │
│   - Request validation (Zod schema middleware)         │
└───────────────────────────┬────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────┐
│                     Controllers                        │
│   - Extract validated params, query, body              │
│   - Delegate directly to Domain Services               │
│   - Map domain results to standard DTOs                │
│   - Format errors into RFC 7807 problem+json           │
└───────────────────────────┬────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────┐
│                   Domain Services                      │
│   - Business logic, invariants, and validation rules   │
│   - Orchestrate crypto, transactions, and audit logs   │
│   - Enforce tenant isolation logic                     │
│   - Emit background jobs (BullMQ)                      │
└───────────────────────────┬────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────┐
│                    Repositories                        │
│   - Direct Drizzle ORM queries                         │
│   - Mandatory restaurant_id parameterization           │
│   - Transaction-local `withTenantContext` RLS scoping  │
└───────────────────────────┬────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────┐
│        PostgreSQL 16 (FORCE ROW LEVEL SECURITY)        │
└────────────────────────────────────────────────────────┘
```

---

## 5. Technology Decisions & Rationale

| Layer                   | Choice                                        | Rationale                                                                                                                                                        |
| :---------------------- | :-------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Monorepo Manager**    | `pnpm` workspaces                             | Fast, deterministic disk space savings, native workspace isolation, strict dependency graph.                                                                     |
| **Database ORM**        | Drizzle ORM                                   | High-performance, lightweight, SQL-like type safety, zero runtime overhead, native migration engine (`drizzle-kit`).                                             |
| **Backend Framework**   | Node.js + Express + TS                        | Industry standard, robust middleware ecosystem, enterprise observability support.                                                                                |
| **Cache & Queue**       | Redis 7 + BullMQ                              | Low-latency rate limiting, token family revocation, and reliable background job handling.                                                                        |
| **Motion & UI**         | `beUI` + `Framer Motion` + `@hugeicons/react` | Product-grade micro-interactions, spring physics, accessibility (reduced-motion tokens), authentic liquid-morphing menu surfaces, and cohesive SVG stroke icons. |
| **Customer Typography** | Self-hosted Newsreader / Fraunces             | Warm, sophisticated editorial tone matching Claude's aesthetic without runtime CDN calls or third-party cookies.                                                 |
| **Data Protection**     | AES-256-GCM + Argon2id                        | Industry gold standard for column encryption (VPAs) and credential hashing.                                                                                      |

---

## 6. Core Architectural Invariants

### 6.1 100% Anonymous Diner Tipping Flow

- **Zero Diner Identification**: Diners are completely anonymous. No customer name, email, phone number, or payment card data is ever requested, captured, or stored anywhere in the application or database.
- **Direct UPI Intent**: Diners interact solely with waiter selection and amount presets before launching out-of-band UPI deep links (`upi://pay`).

### 6.2 Multi-Role Restaurant Accounts & Least-Privilege RBAC (`M8-T03`)

- **Role Tiers**: `restaurant_users` supports `admin` (with `'owner'` preserved as an equivalent alias), `manager`, `waiter`, and `kitchen` accounts per restaurant.
- **Route-Level Enforcement**:
  - **Owner / Primary Admin (`['admin', 'owner']`)**: User & access management (`/users`), audit logs (`/audit`), billing/subscription checkout (`/admin/billing/*`), and impersonation approvals (`/impersonation-requests/*`).
  - **Restaurant Management (`['admin', 'owner', 'manager']`)**: Staff roster, QR placements & tables, analytics, venue settings, places search, and support tickets.
  - **Floor / Kitchen (`waiter`, `kitchen`)**: Denied (`403`) across all `/api/v1/admin/*` endpoints and `apps/admin` screens; authenticates via email+password or tenant-scoped `staffCode` + 4–6 digit Argon2id shift PIN (`POST /api/v1/admin/auth/pin-login`) for dedicated operational portals.

### 6.3 Motion & Floating Navigation Architecture

- **Authentic Liquid-Morph Floating Menu** (`apps/admin/src/components/ui/liquid-morph-floating-menu.tsx`):
  - Provides a tactile, fluid single-container morphing menu with glup's signature brand yellow (`#FFE862`) pill expanding into an editorial dark `#242424` panel.
  - Features a balanced bottom bar with the action label (`Menu` / `Close`) on the leading (left) end and the morphing hamburger / close icon on the trailing (right) end.
  - Implements `SharedLayoutBg` gliding hover physics across navigation items with zero canvas or WebGL overhead.
- **Spring-Physics Motion Components** (`apps/admin/src/components/motion/`):
  - Utilizes `beUI` spring physics (`stiffness: 245, damping: 36, mass: 1.2`) for seamless layout gliding across tabs (`SharedLayoutBg`) and menu items.
  - Houses the composable `DateRangePickerDropdown` calendar popover with smooth month slide transitions, keyboard navigation, and year jump grid for analytics telemetry filtering.

### 6.4 Modular Custom Plans & Entitlement Architecture (`M8-T02`)

- **Three Independently Billable Commercial Modules**:
  1. `tipping`: Direct zero-commission peer-to-peer waitstaff UPI tipping, encrypted VPA management, and tip analytics.
  2. `reviews`: Un-gated Google Maps review link generator and diner review tap attribution.
  3. `ordering`: Unified dining operations suite encompassing Customer QR Self-Ordering, Waiter Portal, Kitchen KDS, Menu & Inventory, Loyalty, and Razorpay Online Payments.
- **Server-Side Pricing Authority**: Custom plan checkouts (`POST /api/v1/admin/billing/quote` & `POST /api/v1/admin/billing/onboarding/pay`) and Super Admin assignments evaluate pricing strictly from PostgreSQL (`module_catalog` + `billing_duration_discounts`), never trusting client totals.
- **Fail-Closed Runtime Enforcement**: `entitlementService` resolves tenant modules inside RLS (`withTenantContext`), caches active entitlements for 15 seconds across process memory and Redis, invalidates immediately on checkout or Portal entitlement changes, and rejects uncontracted endpoint access with RFC 7807 `403 MODULE_NOT_INCLUDED`.

### 6.5 Menu, Modifier Catalog, Recipe Inventory & EXIF-Stripped Media Pipeline (`M8-T04`)

- **Integer Paise Precision**: Menu item `base_price_paise`, `modifier_options.price_delta_paise`, and `inventory_items.cost_per_unit_paise` are persisted strictly as integers in paise to eliminate IEEE-754 floating-point drift across modifiers, GST calculation, and Razorpay checkout.
- **Unified Modifier Groups & Dual Stock Tracking**: `modifier_groups` + `modifier_options` support both single-select portion sizes and multi-select paid add-ons. Items support optional portion stock (`track_stock` / `stock_quantity`) alongside relational `recipe_ingredients` referencing ingredient-level `inventory_items`.
- **Sanitized Media Pipeline**: `mediaStorageService` enforces magic-byte raster verification (JPEG/PNG/WebP/GIF only), strips EXIF GPS/device metadata and normalizes assets to WebP (`1024px` max) via `sharp`, persists to S3/MinIO (with local fallback directory in non-production), and serves assets from `/api/v1/public/media/:restaurantId/:filename` or `S3_PUBLIC_BASE_URL`.

### 6.6 Active Dining Table Sessions & Diner Waiter-Call Lifecycle (`M8-T05`)

- **Atomic Single-Live-Session Invariant**: PostgreSQL partial unique index `uq_table_sessions_one_live_per_table` (`WHERE status IN ('open', 'billing')`) enforces at most one live session per physical table, clearing reservation holds upon seating and resolving lingering waiter calls on close.
- **Least-Privilege Floor RBAC (`RESTAURANT_FLOOR_ROLES`)**: Operational endpoints (`/tables/floor`, `/seat`, `/request-bill`, `/free`, `/waiter-calls/*`) grant `admin`, `owner`, `manager`, and `waiter` access when the `ordering` module is active, while keeping `kitchen` blocked (`403`) and reserving structural table creation/deletion/QR rotation for `RESTAURANT_MANAGEMENT_ROLES`.

### 6.7 Transactional Order Engine, Zero Client Price Trust & Stock Atomicity (`M9-T01`)

- **Authoritative Server Pricing & GST Split**: Customer and staff placement endpoints accept item IDs, quantities, and modifier option IDs only; `orderRepository` locks catalog rows and computes `unitBasePricePaise`, `modifiersTotalPaise`, `lineTotalPaise`, `subtotalPaise`, and tax-exclusive GST (`ORDER_DEFAULT_GST_BPS`, evenly split into `cgstPaise + sgstPaise`) strictly in integer paise.
- **Advisory-Locked Idempotency & Inventory Atomicity**: Each order runs inside `withTenantContext` with PostgreSQL advisory locks on `(restaurant_id, idempotency_key)` and `(restaurant_id, 'order_num')`, deterministic UUID-ordered `FOR UPDATE` locks across `menu_items` and `inventory_items`, auto-86 disablement when tracked dish stock hits `0`, and exact restock snapshots (`deducted_ingredients`, `track_stock_deducted`, `inventory_deducted`) for safe one-time reversal upon cancellation.

### 6.8 Razorpay Checkout & Raw-Body Webhook Pipeline (`M9-T02`)

- **Strict Isolation From Staff UPI Tipping**: Peer-to-peer staff tips continue executing exclusively via non-custodial `upi://pay` deep links (`tip_intents`), while Razorpay checkout and webhooks operate solely on `orders` / `order_payments` when the `ordering` module is active.
- **Raw-Body HMAC & System-to-Tenant Webhook Handoff**: `app.ts` preserves exact request bytes (`req.rawBody`) for `timingSafeEqual` HMAC-SHA256 signature verification against `RAZORPAY_WEBHOOK_SECRET`, resolves `(restaurantId, orderId)` read-only inside `withSystemContext`, and executes deduplicated `payment_webhook_events` + `order_payments` capture/failure/refund transitions inside `withTenantContext`.

### 6.9 Customer Modular QR Hub & Self-Ordering Experience (`M9-T03`)

- **Entitlement-Adaptive QR Hub (`apps/customer`)**: `HomeScreen` dynamically gates ordering cards, live table occupancy pill, and `Call Waiter` triggers on `enabledModules.includes('ordering')`, leaving tipping-only and review-only restaurants visually untouched.
- **Mobile-First Ordering & Post-Meal Transition**: `CartContext` persists cart selections per QR token in `sessionStorage` with automatic idempotency-key rotation on payload mutations, `MenuScreen` + `ModifierSheet` + `CartCheckoutDrawer` drive counter or Razorpay Checkout ordering (`/t/:token/menu`), and `OrderTrackerScreen` (`/t/:token/orders`) polls kitchen/waiter-call milestones while surfacing zero-commission waitstaff tipping and Google review CTAs.

### 6.10 Tenant-Isolated Socket.IO Real-Time Event Hub (`M10-T01`)

- **Authenticated Multi-Tenant Room Boundaries**: Staff sockets authenticate on handshake via `admin`-realm JWTs (validating live impersonation revocation, `RESTAURANT_ORDER_VIEW_ROLES`, active subscription, and `ordering` module access) and auto-join exclusively `restaurant:<id>`, while explicit cross-tenant `room:join` requests fail closed (`FORBIDDEN_CROSS_TENANT`) and increment rejection telemetry.
- **Isolated Diner Subscriptions & Post-Commit Dispatch**: Customer table sockets presenting active `ordering` QR tokens join only `diner:table:<restaurantId>:<tableId>` and receive sanitized order/call/session payloads (internal staff user IDs stripped), never accessing tenant-wide `restaurant:<id>` feeds. Domain services publish post-commit via `realtimeBus` with sliding-window emit latency metrics (`avgEmitLatencyMs`, `p95EmitLatencyMs`) surfaced on `GET /portal/system/health`, backed by `@socket.io/redis-adapter` with graceful memory fallback when Redis is unreachable.

### 6.11 Dedicated Waiter Floor & POS Portal (`apps/waiter`, `M10-T02`)

- **Floor RBAC & Ordering Entitlement Gating**: Waitstaff authenticate via 4–6 digit Shift PIN (`POST /api/v1/admin/auth/pin-login`) or Email/Password (`POST /api/v1/admin/auth/login`), while both API routes (`RESTAURANT_FLOOR_ROLES` + `requireModule('ordering')`) and `ProtectedRoute` reject `kitchen` accounts and venues without an active `'ordering'` subscription.
- **Live Floor Operations & Least-Privilege POS**: `RealtimeContext` maintains a tenant-scoped Socket.IO subscription triggering instant query invalidation and toast alerts for incoming Waiter Calls (`waiter_call:created`) and kitchen-ready orders (`order:status_changed`). Waiters operate a live floor table map (`vacant`, `occupied`, `billing`, `reserved`), Waiter Call acknowledgment/resolution drawer, sanitized table-side POS builder (`GET /orders/menu`, modifier customization, 86'd locks, idempotent KOT submission), and counter settlement/table-freeing controls.

### 6.12 Dedicated Kitchen Display System Portal (`apps/kitchen`, `M10-T03`)

- **Isolation & Purpose**: `apps/kitchen` (`@tiptable/kitchen`, Vite dev port `3005`) is a dedicated dark high-contrast Kitchen Display System (KDS) web app tailored for back-of-house staff and managers running on kitchen tablets and wall displays without exposing pricing ledgers or general admin/waiter tools.
- **Role & Entitlement Boundary**: Authentication (`src/context/AuthContext.tsx` & `src/screens/LoginScreen.tsx`) supports Shift PIN login as well as Email/Password/MFA, enforcing `hasKitchenAccess`, `canMarkServed`, and `hasOrderingEntitlement` via `src/components/ProtectedRoute.tsx`. On the backend (`apps/api/src/routes/adminOrders.ts`), `RESTAURANT_KITCHEN_ROLES` (`admin`, `owner`, `manager`, `kitchen`, explicitly denying `waiter`) governs the dedicated `/admin/restaurants/:restaurantId/kds/menu` and `/kds/menu/:itemId/availability` Quick-86 endpoints alongside existing KDS order/item status routes.
- **Real-Time KDS Lanes, SLA Timers & Quick-86**: `src/context/RealtimeContext.tsx` joins the tenant-isolated Socket.IO stream (`order:*`, `menu:*`), triggering synthesized Web Audio alerts (`src/lib/sound.ts`: `unlockKdsAudio`, `playKdsOrderChime`), a visual incoming ticket banner, and mute toggle controls in `src/layouts/KdsLayout.tsx`. `src/screens/KdsBoardScreen.tsx` and `src/components/KdsTicketCard.tsx` render 4 live lanes (`Pending`, `Preparing`, `Ready`, `Served`) with live ticking prep timers styled against env-configured thresholds (`VITE_KDS_WARN_MINUTES`, `VITE_KDS_CRITICAL_MINUTES`), per-item readiness toggles, and `src/components/QuickStockDrawer.tsx` for one-tap 86 / stock-out updates.

### 6.13 Modular Admin Shell & Plan-Gated Navigation (`apps/admin`, `M11-T01`)

- **Centralized Module Resolution & Lock Fallbacks**: `apps/admin/src/lib/modules.ts` (`resolveAdminModules`) standardizes module resolution across `subscription -> restaurant -> user` claims with `DEFAULT_ENABLED_MODULES` (`['tipping', 'reviews']`) fallback when omitted, paired with `apps/admin/src/components/ModuleLockedCard.tsx` for uniform plan upgrade fallbacks when navigating directly to restricted views.
- **Plan-Gated Shell & Operational Portal Launchers**: `AdminLayout.tsx` gates sidebar/floating pill items cleanly by module entitlement and owner/admin role, while `DashboardOverview` and `TeamManagementScreen` provide quick launchers to the Waiter Portal (`VITE_WAITER_APP_URL`) and Kitchen KDS (`VITE_KITCHEN_APP_URL`) when the `ordering` module is active (`pill`-mode header shortcuts remain when in pill navigation).
- **Module-Adaptive Overview & Screen Controls**: `DashboardOverview.tsx` tailors subtitles, header CTAs, KPI cards, and bottom operational snapshots to active modules—rendering `Active Orders`, `Menu Availability` (with 86'd count), `Inventory Alerts`, `Tables Occupied` (with pending waiter calls), and an **Ordering & Kitchen Readiness** panel via existing ordering/menu/inventory/floor endpoints when `ordering` is active, while keeping tipping and review KPIs scoped cleanly across `StaffManagementScreen.tsx`, `MenuManagementScreen.tsx`, `InventoryManagementScreen.tsx`, `QrManagementScreen.tsx`, `SettingsScreen.tsx`, and `AnalyticsScreen.tsx`.

### 6.14 Admin Live Orders, Kitchen Telemetry & Waitstaff Access Controls (`apps/admin`, `M11-T02`)

- **Tenant-Scoped Socket.IO Order Sync**: Added `socket.io-client` and `apps/admin/src/context/RealtimeContext.tsx` (`RealtimeProvider`) subscribing to `order:*`, `table:*`, `waiter_call:*`, and `menu:*` events whenever an administrative session (`admin`, `owner`, `manager`) runs on an active `'ordering'` subscription, driving automatic TanStack Query cache invalidation across `DashboardOverview`, `OrdersPage`, and floor management views.
- **Live Orders & Kitchen Telemetry (`OrdersPage.tsx` & `OrderKotBillDrawer.tsx`)**: Added `/orders` (`/admin/orders` alias) gated behind `orderingAllowed` with a live kitchen telemetry strip (queued/preparing counts, ready pickup count, active SLA warning/breach counters against `VITE_KDS_WARN_MINUTES` / `VITE_KDS_CRITICAL_MINUTES`, average prep turnaround, and unpaid dues), status/payment/type/search filters, and the `OrderKotBillDrawer` side drawer offering interactive KOT item preparation toggles, order status/cancellation controls, and itemized CGST/SGST tax bill views with counter settlement capture and print actions.
- **Waitstaff & Kitchen Role Access Controls (`TeamManagementScreen.tsx`)**: Expanded owner/admin `Team & Access` controls with Waitstaff Floor & Kitchen Display access cards (active count, Shift PIN readiness metrics, and quick portal launchers) plus a focused `Reset PIN` workflow and credential-hygiene warnings.

### 6.15 Unified Revenue, Ordering, Tipping & Leaderboard Analytics (`M11-T03`)

- **Shared Analytics Contract & SLA Env Config**: Defined unified response DTOs (`AnalyticsResponseDTO`, `OrderingAnalyticsSummary`, `KitchenPrepSlaMetrics`, `TopDishLeaderboardItem`, `OrderToTipConversionMetrics`, `StaffLeaderboardItem`, `ANALYTICS_EXPORT_TYPES`) in `packages/shared/src/schemas/analytics.ts`, backed by Zod-validated `KDS_WARN_MINUTES` and `KDS_CRITICAL_MINUTES` in `apps/api/src/config/env.ts` (`docs/ENV.md`).
- **Module-Aware PostgreSQL Aggregation Pipeline (`apps/api`)**: Updated `AnalyticsRepository` (`apps/api/src/repositories/analyticsRepository.ts`) to resolve local midnight windows (`00:00:00.000`–`23:59:59.999` in `APP_TIMEZONE` / `?tz=`), compute integer-paise food sales totals, kitchen prep SLA compliance against warning/critical thresholds, top 10 non-cancelled dishes ranked by revenue, same-day table-matched dine-in order-to-tip conversion metrics, daily order/revenue telemetry, and ranked waitstaff tip-initiated leaderboards strictly scoped via tenant RLS (`withTenantTransaction`).
- **Entitlement-Enforced Analytics & Multi-Report CSV Streaming**: `apps/api/src/routes/adminAnalytics.ts` evaluates active plan entitlements via `entitlementService.getTenantEntitlements`, streams CWE-1236 formula-sanitized RFC 4180 CSV downloads for `type=tips`, `type=orders`, and `type=dishes` (`403 MODULE_NOT_INCLUDED` when a module is absent), and preserves the non-custodial `"Tips initiated"` invariant across `apps/admin/src/screens/AnalyticsScreen.tsx`.

### 6.16 Opt-In Diner Loyalty, Dish Favorites & Repeat-Diner Perks (`M12-T01`)

- **Per-Tenant DPDP Act 2023 Opt-In Architecture (`apps/api`)**: Added `loyaltyPrograms`, `loyaltyRewards`, `dinerLoyaltyProfiles`, `dinerOtpChallenges`, `dinerFavorites`, and `loyaltyTransactions` with PostgreSQL `FORCE ROW LEVEL SECURITY` (`0015_fat_overlord.sql`), keyed tenant-isolated HMAC phone blind indexing, AES-256-GCM phone encryption, explicit consent timestamping before OTP dispatch via `OtpProviderService` (`dev_console` | `webhook` | `disabled`), and instant self-service PII erasure (`DELETE /public/loyalty/me`).
- **Atomic Checkout Redemption & Settlement Accrual (`OrderRepository`)**: `placePublicOrder` locks the verified diner's loyalty profile (`FOR UPDATE`), computes authoritative discounts via `computeLoyaltyRewardDiscountPaise` (`fixed_discount`, `percent_discount`, `free_item` matched against cart dishes), debits redeemed points at order creation, awards spend + `menu_items.loyalty_points` bonuses idempotently when orders transition to `paid` (`recordCounterPayment`, `captureRazorpayPayment`, Razorpay capture webhooks), and reverses points cleanly upon order cancellation or refund.
- **Customer & Admin Loyalty UX (`apps/customer` & `apps/admin`)**: Added `DinerLoyaltyContext` (seamless guest local favorite toggles + automatic server sync upon OTP verification), `LoyaltyAuthModal` (DPDP consent, OTP verification, wallet ledger, data erasure), dish `♥` toggles/filters on `MenuScreen`, checkout perk selection inside `CartCheckoutDrawer`, and `LoyaltyManagementScreen` (`/loyalty`, `'ordering'`-gated) in `apps/admin`.

### 6.17 Multi-Payment Bill Splitting, Takeaway Counter Queue & 80mm Print Receipts (`M12-T02`)

- **Transactional Split Ledger & Takeaway Tokens (`apps/api` & `@tiptable/shared`)**: Extended `orders` (`token_number`, `takeaway_collected_at`) and `order_payments` (`split_label`, `split_items`) via Drizzle migration `0016_cool_rafael_vega.sql`. `OrderRepository` assigns sequential tenant-isolated `TK-XX` pickup tokens for `takeaway` orders, computes cumulative `paidPaise` / `remainingPaise` balances across `recordCounterPayment`, `recordSplitPayments` (supporting multi-tender equal/item-wise/custom capture under `FOR UPDATE` locking), and partial Razorpay shares (`prepareRazorpayOrder` / `captureRazorpayPayment` / `processRazorpayWebhookEvent`), and handles counter pickup handoffs (`collectTakeawayOrder`). Food settlements remain strictly isolated from 0%-cut P2P staff UPI tipping.
- **Waiter Split Settlement, Takeaway Queue & Printable Slips (`apps/waiter`)**: Added `SplitBillModal` (Equal 2–12x split + proportional GST item-wise allocation), `TakeawayQueueScreen` (`/takeaway` route displaying `Preparing`, `Ready at Counter`, and `Collected` lanes with real-time Socket.IO invalidation), and `PrintableReceiptView` (portal-isolated `80mm` `@media print` GST tax invoice, individual split receipts, and kitchen KOT slips).
- **Admin, Kitchen & Diner Tracker Updates (`apps/admin`, `apps/kitchen`, `apps/customer`)**: Added inline Equal/Item split settlement, `Mark Collected` controls, and isolated `80mm` drawer printing in `OrderKotBillDrawer` & `OrdersPage`; highlighted `TK-XX` takeaway tokens and added per-ticket KOT print dialogs in Kitchen `KdsTicketCard`; and added partial paid/balance breakdowns plus optional online split Razorpay share checkout (`Split Bill Online`) on Customer `OrderTrackerScreen`.

### 6.18 Multi-Branch Outlet Switching & Enterprise Security / Load Audit (`M12-T03`)

- **Group Linking with Strict Per-Outlet RLS (`apps/api` & `@tiptable/shared`)**: Added `restaurant_groups`, `restaurant_group_memberships` (`FORCE ROW LEVEL SECURITY`), and `restaurants.group_id` via `0017_majestic_gorgon.sql`, alongside `packages/shared/src/schemas/branches.ts`. Every outlet retains independent `subscriptions`, `enabledModules`, menus, orders, staff, and PostgreSQL RLS isolation; owners/managers cannot combine tenants into multi-tenant JWTs. Instead, `POST /api/v1/admin/auth/switch-branch` re-verifies active branch membership, issues a fresh single-tenant JWT (`restaurantId`), rotates the refresh session atomically, and audits `BRANCH_OUTLET_SWITCHED`. Owners can also provision sibling outlets (`POST /api/v1/admin/branches`) while portal `super_admin` operators can link outlets (`GET /portal/groups`, `POST /portal/restaurants/:id/group-link`).
- **Admin Outlet Switcher & Cache/Socket Reset (`apps/admin`)**: Added `BranchSwitcher.tsx` inside `AdminLayout.tsx` plus self-serve `+ Add Branch Outlet` creation, backed by `AuthContext.switchBranch` clearing TanStack Query caches (`queryClient.clear()`) and `RealtimeContext` cleanly rotating the Socket.IO connection onto the target `restaurant:<id>` room.
- **Enterprise OWASP, RLS, Load & E2E Verification**: Verified all 34 tenant-scoped PostgreSQL tables against live `pg_class` / `pg_policies`, expanded automated OWASP Top-10 assertions in `apps/api/tests/enterpriseSecurityAudit.test.ts`, added concurrent QR ordering & branch-switching `k6` load scenarios in `load-tests/ordering-and-branches.js`, and modernized Playwright E2E + `@axe-core/playwright` WCAG 2.1 AA specs (`e2e/*.spec.ts`) across all frontend consoles while fixing contrast and missing button `aria-label` defects.
