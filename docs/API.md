# glup REST API Specification

This document defines the REST API architecture, authentication schemas, error envelopes, and endpoint contracts for the glup backend (`apps/api`). All versioned endpoints live under `/api/v1`.

---

## 1. Error Envelope: RFC 7807 Problem Details

All error responses from the API strictly adhere to **RFC 7807 (`application/problem+json`)**:

```json
{
  "type": "https://glup.in/errors/validation-error",
  "title": "Unprocessable Entity",
  "status": 422,
  "detail": "The request body failed validation constraints.",
  "instance": "/api/v1/public/tips/intent",
  "code": "VALIDATION_FAILED",
  "requestId": "req_01j7q3b2x8e30k5j4v",
  "invalidParams": [
    {
      "name": "amountInr",
      "reason": "Tip amount must be between ₹1 and ₹10,000."
    }
  ]
}
```

### Standard Error Codes

| HTTP Status | Code                    | Meaning                                                                        |
| :---------: | :---------------------- | :----------------------------------------------------------------------------- |
|    `400`    | `BAD_REQUEST`           | Malformed JSON or invalid parameter syntax.                                    |
|    `401`    | `UNAUTHORIZED`          | Missing, expired, or invalid access token.                                     |
|    `403`    | `FORBIDDEN`             | Insufficient role permissions or cross-tenant access violation.                |
|    `403`    | `MODULE_NOT_INCLUDED`   | Requested capability module is not active in the restaurant's contracted plan. |
|    `404`    | `NOT_FOUND`             | Requested entity, restaurant token, or route does not exist.                   |
|    `409`    | `CONFLICT`              | Resource conflict (e.g. duplicate email or table number).                      |
|    `422`    | `VALIDATION_FAILED`     | Request schema validation failure (details in `invalidParams`).                |
|    `429`    | `RATE_LIMITED`          | Rate limit threshold exceeded. Includes `Retry-After` header.                  |
|    `500`    | `INTERNAL_SERVER_ERROR` | Unhandled internal exception (redacted in non-development).                    |
|    `503`    | `SERVICE_UNAVAILABLE`   | Database or Redis readiness probe failed.                                      |

---

## 2. Authentication Realms

The API supports three distinct authentication contexts:

1. **Public Context**: No auth header required. Protected by strict sliding-window Redis rate limiters.
2. **Restaurant Admin Realm (`/api/v1/admin`)**:
   - `Authorization: Bearer <access_token>` (15-minute JWT).
   - Rotating refresh token stored in an `httpOnly`, `Secure`, `SameSite=Strict` cookie (`tiptable_admin_rf`).
3. **Company Portal Realm (`/api/v1/portal`)**:
   - Isolated JWT secret, audience, and cookie name (`tiptable_portal_rf`).
   - Mandatory TOTP MFA validation. Optional IP CIDR allowlist enforcement.

---

## 3. Public Endpoints (`/api/v1/public`)

### 3.1 Resolve QR Token

- **Method**: `GET /api/v1/public/restaurants/token/:token`
- **Rate Limit**: 60 requests / minute / IP
- **Description**: Resolves a customer table QR code token to retrieve restaurant branding and table info. When `enabledModules` includes `'ordering'`, the `table` object also includes `seats`, `status` (`vacant` | `occupied` | `billing` | `reserved`), and `activeSession`.
- **Public Table Service Endpoints (`M8-T05`, requires `ordering` module + table QR token)**:
  - `POST /api/v1/public/table-sessions/join`: Opens or idempotently joins a live table session (`{ token, partySize? }`).
  - `POST /api/v1/public/waiter-calls`: Creates or deduplicates an active service request (`{ token, reason, note? }`); automatically moves an `'open'` session to `'billing'` when `reason === 'bill'`.
  - `GET /api/v1/public/waiter-calls/status?token=...`: Returns active service call status and current live table session summary.
- **Public Menu & Order Placement Endpoints (`M9-T01`, requires `ordering` module + valid QR token)**:
  - `GET /api/v1/public/restaurants/:id/menu`: Returns active menu categories and available items with modifier groups (`recipeIngredients` and warehouse stock levels excluded).
  - `POST /api/v1/public/orders`: Rate-limited (`RATE_LIMIT_ORDER_MAX`), idempotent QR order placement (`{ token, idempotencyKey, paymentMode, guestName?, guestNotes?, items }`) computing authoritative paise totals + GST server-side and deducting dish/ingredient stock atomically. Returns `201 Created` on initial placement or `200 OK` (`idempotentReplay: true`) on identical replay (`409 IDEMPOTENCY_KEY_CONFLICT` if payload differs; `409 TABLE_BILLING_LOCKED` if session is settling bill).
  - `GET /api/v1/public/orders/session?token=...`: Lists orders attached to the current live session of the diner's table.
  - `GET /api/v1/public/orders/:orderId?token=...`: Retrieves live kitchen item and order status scoped strictly to the resolved table token.
- **Public Online Checkout & Webhook Endpoints (`M9-T02`, requires `ordering` module + valid QR token, strictly isolated from 0%-cut P2P UPI tipping)**:
  - `POST /api/v1/public/orders/:orderId/payments/razorpay/create`: Creates or reuses an unpaid/partially-paid table order's Razorpay `gatewayOrderId` (`{ token, amountPaise?, splitLabel? }`) and returns public Checkout options (`keyId`, `gatewayOrderId`, `amountPaise`, `currency`). When `amountPaise` is omitted, defaults to remaining unpaid balance. Fails closed with `503 PAYMENT_GATEWAY_NOT_CONFIGURED` if keys are unset or `409 PAYMENT_AMOUNT_EXCEEDS_BALANCE` if requested share exceeds `remainingPaise`.
  - `POST /api/v1/public/orders/:orderId/payments/razorpay/verify`: Performs timing-safe HMAC-SHA256 verification (`{ token, razorpayOrderId, razorpayPaymentId, razorpaySignature }`), records capture, sets `orders.paymentStatus = 'paid'` + awards loyalty points once cumulative captured payments cover `totalPaise`, and auto-confirms `'pending'` orders.
  - `POST /api/v1/webhooks/razorpay`: Server-to-server webhook endpoint authenticating exact raw HTTP request bytes via `x-razorpay-signature` HMAC-SHA256, enforcing `x-razorpay-event-id` replay deduplication and amount matching across `payment.captured`, `order.paid`, `payment.failed`, and `refund.processed`.
- **Public Opt-In Diner Loyalty & Favorites Endpoints (`M12-T01`, requires `ordering` module + valid QR token)**:
  - `GET /api/v1/public/loyalty/overview?token=...`: Returns loyalty earn rules, active rewards, and (if valid scoped `Bearer` diner JWT is sent) the verified diner's balance, saved favorites, and recent transactions.
  - `POST /api/v1/public/loyalty/otp/request`: Rate-limited (`RATE_LIMIT_OTP_MAX`) OTP challenge creation requiring `consentAccepted: true` (DPDP Act 2023) before sending a 6-digit verification code.
  - `POST /api/v1/public/loyalty/otp/verify`: Timing-safe verification of the 6-digit challenge (with max-attempt lockout), creating/updating `diner_loyalty_profiles`, syncing local guest favorites, issuing welcome bonus points, and returning a scoped `tiptable-diner` JWT.
  - `GET /api/v1/public/loyalty/me?token=...`: Returns the authenticated diner's wallet, favorites, and ledger.
  - `POST /api/v1/public/loyalty/favorites/toggle`: Toggles a dish favorite (`{ token, menuItemId }`) on the verified diner profile.
  - `DELETE /api/v1/public/loyalty/me?token=...`: Executes DPDP Act 2023 self-service erasure of phone PII, favorites, OTP challenges, and loyalty profile while preserving anonymized financial `orders` totals.
  - `POST /api/v1/public/orders` also accepts optional `loyaltyRewardId` paired with `Authorization: Bearer <dinerToken>` to redeem perks (`fixed_discount`, `percent_discount`, `free_item`) atomically inside the order transaction and accrue points upon settlement (`paymentStatus = 'paid'`).
- **Response `200 OK`**:

```json
{
  "restaurant": {
    "id": "018f2d5e-9a2c-7b1e-92b5-123456789abc",
    "name": "Bombay Brasserie",
    "slug": "bombay-brasserie",
    "logoUrl": "https://media.glup.in/restaurants/logo.png",
    "googleReviewUrl": "https://g.page/r/Cb_example/review",
    "tipPresets": [20, 50, 100, 200],
    "minTipInr": 1,
    "maxTipInr": 10000,
    "enabledModules": ["tipping", "reviews"]
  },
  "table": {
    "id": "018f2d5e-9a2c-7b1e-92b5-987654321def",
    "tableNumber": "T-12",
    "section": "Terrace"
  }
}
```

### 3.2 List Active Waitstaff

- **Method**: `GET /api/v1/public/restaurants/:id/staff`
- **Rate Limit**: 60 requests / minute / IP
- **Description**: Returns the active waitstaff roster for a restaurant. **VPAs are strictly excluded.**
- **Response `200 OK`**:

```json
{
  "staff": [
    {
      "id": "018f2d5e-9a2c-7b1e-92b5-333333333333",
      "displayName": "Ramesh Kumar",
      "roleLabel": "Senior Server",
      "photoUrl": "https://media.glup.in/staff/ramesh.webp"
    }
  ]
}
```

### 3.3 Create Tip Intent & Build UPI Link

- **Method**: `POST /api/v1/public/tips/intent`
- **Rate Limit**: 10 requests / minute / IP; 5 requests / minute / waiter
- **Description**: Validates tip amount, decrypts waiter VPA, logs intent, and returns formatted UPI deep link.
- **Request Body**:

```json
{
  "token": "qr_tok_9b2c7b1e92b5...",
  "staffId": "018f2d5e-9a2c-7b1e-92b5-333333333333",
  "amountInr": 100
}
```

- **Response `201 Created`**:

```json
{
  "intentId": "018f2d5e-9a2c-7b1e-92b5-444444444444",
  "upiLink": "upi://pay?pa=ramesh@okaxis&pn=Ramesh%20Kumar&am=100&cu=INR&tn=Tip%20for%20Ramesh%20at%20Bombay%20Brasserie",
  "payeeName": "Ramesh Kumar",
  "amountInr": 100,
  "restaurantName": "Bombay Brasserie"
}
```

### 3.4 Track Google Review Tap

- **Method**: `POST /api/v1/public/restaurants/:id/review-tap`
- **Rate Limit**: 30 requests / minute / IP
- **Request Body**:

```json
{
  "token": "qr_tok_9b2c7b1e92b5...",
  "source": "home_card"
}
```

- **Response `204 No Content`**

### 3.5 Submit Landing Demo Lead

- **Method**: `POST /api/v1/public/leads`
- **Rate Limit**: 5 requests / hour / IP
- **Request Body**:

```json
{
  "contactName": "Vikram Malhotra",
  "email": "vikram@malhotrahospitality.in",
  "phone": "+919876543210",
  "restaurantName": "Spice Court",
  "city": "Bengaluru",
  "notes": "Interested in 3 branches.",
  "turnstileToken": "0.cf-dummy-token"
}
```

- **Response `201 Created`**

### 3.6 List Subscription Pricing Plans & Modular Catalog

- **Method**: `GET /api/v1/public/billing/plans` & `GET /api/v1/public/billing/modules`
- **Rate Limit**: 60 requests / minute / IP
- **Description**: `/public/billing/plans` returns active preset tiers including `enabledModules`. `/public/billing/modules` returns the standalone billable module catalog (`tipping`, `reviews`, `ordering`) and active multi-month discount tiers (`1m`, `3m`, `6m`, `12m`).
- **Response `200 OK`**:

```json
{
  "plans": [
    {
      "id": "018f2d5e-9a2c-7b1e-92b5-111111111111",
      "name": "1 Month",
      "code": "monthly",
      "priceInr": 99,
      "durationMonths": 1,
      "monthlyFeeInr": 99
    },
    {
      "id": "018f2d5e-9a2c-7b1e-92b5-222222222222",
      "name": "3 Months",
      "code": "quarterly",
      "priceInr": 269,
      "durationMonths": 3,
      "monthlyFeeInr": 90
    },
    {
      "id": "018f2d5e-9a2c-7b1e-92b5-333333333333",
      "name": "6 Months",
      "code": "semi_annual",
      "priceInr": 549,
      "durationMonths": 6,
      "monthlyFeeInr": 92
    },
    {
      "id": "018f2d5e-9a2c-7b1e-92b5-444444444444",
      "name": "12 Months (Yearly)",
      "code": "yearly",
      "priceInr": 1029,
      "durationMonths": 12,
      "monthlyFeeInr": 86
    }
  ]
}
```

---

## 4. Restaurant Admin Endpoints (`/api/v1/admin`)

Role-based access control (`M8-T03`):

- `waiter` and `kitchen` roles are denied (`403 FORBIDDEN`) on general `/api/v1/admin/restaurants/:restaurantId/*` management routes and `/api/v1/admin/billing/*`. Floor routes (`/tables/floor`, `/seat`, `/request-bill`, `/free`, `/waiter-calls/*`, `POST .../orders`, `POST .../cancel`, `POST .../payments/counter`) admit `RESTAURANT_FLOOR_ROLES` (`admin`, `owner`, `manager`, `waiter`). Order/KDS view and status routes admit `RESTAURANT_ORDER_VIEW_ROLES` (adding `kitchen`, which is constrained exclusively to `'preparing'` / `'ready'` transitions).
- `Bearer (Admin/Owner)` allows `admin` and `owner`.
- `Bearer (Admin/Manager)` allows `admin`, `owner`, and `manager`.

| Method   | Path                                                                         |          Auth          | Description                                                                                                                                                                                                                                                  |
| :------- | :--------------------------------------------------------------------------- | :--------------------: | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/admin/auth/login`                                                          |          None          | Initial email + password authentication; triggers MFA if enabled, or returns `403 ACCOUNT_SUSPENDED` (`Suspended account. Please contact support.`) when suspended.                                                                                          |
| `POST`   | `/admin/auth/pin-login`                                                      |          None          | Shift PIN login (`{ restaurantSlug, staffCode \| email, pin }`) verifying Argon2id 4–6 digit PIN with brute-force lockout (`423 LOCKED` after `MAX_FAILED_LOGIN_ATTEMPTS`) and issuing role-scoped session cookies + JWT.                                    |
| `POST`   | `/admin/auth/mfa/challenge`                                                  |       Temp Token       | Verify 6-digit TOTP code and issue session cookies + JWT.                                                                                                                                                                                                    |
| `POST`   | `/admin/auth/refresh`                                                        |         Cookie         | Rotate refresh token and issue new 15m access token.                                                                                                                                                                                                         |
| `POST`   | `/admin/auth/logout`                                                         |         Bearer         | Revoke current session.                                                                                                                                                                                                                                      |
| `POST`   | `/admin/auth/logout-all`                                                     |         Bearer         | Revoke all active sessions for this user.                                                                                                                                                                                                                    |
| `GET`    | `/admin/auth/me`                                                             |         Bearer         | Retrieve current user session (`id`, `email`, `staffCode`, `fullName`, `role`), restaurant profile (`adminLayout`), `enabledModules`, and subscription grace/reactivation metadata (`inGracePeriod`, `gracePeriodEndsAt`, `currentPeriodEnd`, `lastPlanId`). |
| `GET`    | `/admin/auth/branches`                                                       | Bearer (Admin/Manager) | List accessible sibling outlets inside the user's hospitality group (`{ group, currentRestaurantId, branches }`), including independent per-branch plan status and active modules (`403` during support impersonation or for waiter/kitchen roles).          |
| `POST`   | `/admin/auth/switch-branch`                                                  | Bearer (Admin/Manager) | Rotate single-tenant admin JWT and refresh cookie session pinned to `targetRestaurantId` (`{ targetRestaurantId }`), updating `SwitchBranchResponseDTO` and emitting `BRANCH_OUTLET_SWITCHED` audit log (`403` during impersonation).                        |
| `POST`   | `/admin/branches`                                                            |  Bearer (Admin/Owner)  | Self-serve creation of a sibling branch outlet under the owner's hospitality group (`CreateBranchOutletSchema`), provisioned with an independent `unpaid` plan and owner membership (`BRANCH_OUTLET_CREATED` audit event).                                   |
| `GET`    | `/admin/billing/modules`                                                     |  Bearer (Admin/Owner)  | Retrieve active standalone modules (`tipping`, `reviews`, `ordering`) and duration discount tiers.                                                                                                                                                           |
| `POST`   | `/admin/billing/quote`                                                       |  Bearer (Admin/Owner)  | Compute authoritative server-side pricing quote (`{ modules, durationMonths }`) against PostgreSQL rates.                                                                                                                                                    |
| `POST`   | `/admin/billing/onboarding/pay`                                              |  Bearer (Admin/Owner)  | Activate preset plan (`{ planId }`) or custom modular plan (`{ modules, durationMonths }`), issue paid invoice, sync experience toggles, and refresh access JWT.                                                                                             |
| `GET`    | `/admin/restaurants/:restaurantId/users`                                     |  Bearer (Admin/Owner)  | List multi-role team accounts (`admin`, `manager`, `waiter`, `kitchen`), with optional `?role=` filter.                                                                                                                                                      |
| `POST`   | `/admin/restaurants/:restaurantId/users`                                     |  Bearer (Admin/Owner)  | Create team/shift user account with email/password and/or tenant-scoped `staffCode` + Argon2id 4–6 digit shift PIN.                                                                                                                                          |
| `PATCH`  | `/admin/restaurants/:restaurantId/users/:userId`                             |  Bearer (Admin/Owner)  | Update role, active state, name, email, `staffCode`, password, or PIN; prevents self-lockout/last-admin removal and revokes sessions on deactivation, role change, or credential update.                                                                     |
| `DELETE` | `/admin/restaurants/:restaurantId/users/:userId`                             |  Bearer (Admin/Owner)  | Soft delete team account (enforcing self/last-admin protection) and revoke all active sessions.                                                                                                                                                              |
| `GET`    | `/admin/restaurants/:restaurantId/staff`                                     | Bearer (Admin/Manager) | List all waitstaff tip/profile members (includes masked VPAs like `r***@okaxis`).                                                                                                                                                                            |
| `POST`   | `/admin/restaurants/:restaurantId/staff`                                     | Bearer (Admin/Manager) | Add waitstaff tip profile (display name, role, photo upload, VPA).                                                                                                                                                                                           |
| `PUT`    | `/admin/restaurants/:restaurantId/staff/:staffId`                            | Bearer (Admin/Manager) | Update waitstaff details, active status, or VPA.                                                                                                                                                                                                             |
| `DELETE` | `/admin/restaurants/:restaurantId/staff/:staffId`                            | Bearer (Admin/Manager) | Soft delete waitstaff profile.                                                                                                                                                                                                                               |
| `GET`    | `/admin/restaurants/:restaurantId/qr`                                        | Bearer (Admin/Manager) | List restaurant dining tables and assigned active QR tokens.                                                                                                                                                                                                 |
| `POST`   | `/admin/restaurants/:restaurantId/qr/rotate`                                 | Bearer (Admin/Manager) | Invalidate current QR token and issue a new high-entropy token.                                                                                                                                                                                              |
| `POST`   | `/admin/restaurants/:restaurantId/tables`                                    | Bearer (Admin/Manager) | Create a new dining table (with optional seating capacity `seats`) and assign QR token.                                                                                                                                                                      |
| `POST`   | `/admin/restaurants/:restaurantId/tables/bulk`                               | Bearer (Admin/Manager) | Bulk-generate uniquely numbered dining tables with seating capacities and provisioned QR tokens.                                                                                                                                                             |
| `PATCH`  | `/admin/restaurants/:restaurantId/tables/:tableId`                           | Bearer (Admin/Manager) | Update table number, section, seating capacity (`seats`), or reservation hold metadata.                                                                                                                                                                      |
| `GET`    | `/admin/restaurants/:restaurantId/tables/floor`                              |  Bearer (Floor Staff)  | Retrieve live floor occupancy states (`vacant`, `occupied`, `billing`, `reserved`), active sessions, and open waiter calls (`ordering` module + `admin`/`owner`/`manager`/`waiter`).                                                                         |
| `POST`   | `/admin/restaurants/:restaurantId/tables/:tableId/seat`                      |  Bearer (Floor Staff)  | Idempotently seat a party on a table (`open` session, clearing reservation holds) (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                                                                            |
| `POST`   | `/admin/restaurants/:restaurantId/tables/:tableId/request-bill`              |  Bearer (Floor Staff)  | Flag the live table session as `'billing'` (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                                                                                                                   |
| `POST`   | `/admin/restaurants/:restaurantId/tables/:tableId/free`                      |  Bearer (Floor Staff)  | Close live table session, resolve lingering waiter calls, and return table to `'vacant'` (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                                                                     |
| `GET`    | `/admin/restaurants/:restaurantId/waiter-calls`                              |  Bearer (Floor Staff)  | List active (`pending`/`acknowledged`) or historical waiter calls (`?activeOnly=false`) (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                                                                      |
| `POST`   | `/admin/restaurants/:restaurantId/waiter-calls/:callId/respond`              |  Bearer (Floor Staff)  | Acknowledge or resolve a diner waiter call (`{ action: 'acknowledge' \| 'resolve' }`) (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                                                                        |
| `GET`    | `/admin/restaurants/:restaurantId/orders`                                    |   Bearer (Order/KDS)   | List restaurant orders filtered by `status`, `orderType`, `tableSessionId`, or `tableId` (`ordering` module + `RESTAURANT_ORDER_VIEW_ROLES`).                                                                                                                |
| `GET`    | `/admin/restaurants/:restaurantId/orders/takeaway-queue`                     |   Bearer (Order/KDS)   | List active & collected takeaway counter orders with `tokenNumber` (`TK-XX`) and live payment balances (`ordering` module + `RESTAURANT_ORDER_VIEW_ROLES`).                                                                                                  |
| `GET`    | `/admin/restaurants/:restaurantId/orders/menu`                               |  Bearer (Floor Staff)  | Retrieve read-only POS menu catalog (categories, prices, modifiers, and 86 availability flags; internal recipes & stock counts masked) (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                       |
| `GET`    | `/admin/restaurants/:restaurantId/orders/:orderId`                           |   Bearer (Order/KDS)   | Retrieve hydrated order with items, modifier snapshots, and payment ledger (`ordering` module + `RESTAURANT_ORDER_VIEW_ROLES`).                                                                                                                              |
| `POST`   | `/admin/restaurants/:restaurantId/orders`                                    |  Bearer (Floor Staff)  | Place idempotent dine-in or takeaway staff POS order (assigning sequential `TK-XX` tokens for takeaway) with atomic stock deduction (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                          |
| `PATCH`  | `/admin/restaurants/:restaurantId/orders/:orderId/status`                    |   Bearer (Order/KDS)   | Transition order status (`kitchen` restricted to `preparing`/`ready`; `cancelled` triggers stock restock) (`ordering` module + `RESTAURANT_ORDER_VIEW_ROLES`).                                                                                               |
| `POST`   | `/admin/restaurants/:restaurantId/orders/:orderId/cancel`                    |  Bearer (Floor Staff)  | Cancel an unserved order with reason and atomically restore deducted dish & ingredient stock once (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                                                            |
| `PATCH`  | `/admin/restaurants/:restaurantId/orders/:orderId/items/:itemId/status`      |   Bearer (Order/KDS)   | Update individual item KDS preparation status and auto-sync parent order milestones (`ordering` module + `RESTAURANT_ORDER_VIEW_ROLES`).                                                                                                                     |
| `POST`   | `/admin/restaurants/:restaurantId/orders/:orderId/payments/counter`          |  Bearer (Floor Staff)  | Capture counter settlement (`counter_cash`, `counter_upi`, `counter_card`) for remaining unpaid balance on an order (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                                          |
| `POST`   | `/admin/restaurants/:restaurantId/orders/:orderId/payments/split`            |  Bearer (Floor Staff)  | Record multiple equal, item-wise, or custom split tenders into `order_payments` (`{ mode, payments }`); promotes order to `paid` and awards loyalty points once full invoice balance is covered (`ordering` module + `RESTAURANT_FLOOR_ROLES`).              |
| `POST`   | `/admin/restaurants/:restaurantId/orders/:orderId/takeaway/collect`          |  Bearer (Floor Staff)  | Mark a takeaway counter order picked up, transitioning `status` to `'served'` and recording `takeawayCollectedAt` (`ordering` module + `RESTAURANT_FLOOR_ROLES`).                                                                                            |
| `GET`    | `/admin/restaurants/:restaurantId/kds/menu`                                  |  Bearer (Kitchen/Mgr)  | Retrieve KDS dish catalog and availability (86) status for quick stock-out controls (`ordering` module + `RESTAURANT_KITCHEN_ROLES`: `admin`, `owner`, `manager`, `kitchen`; denies `waiter`).                                                               |
| `PATCH`  | `/admin/restaurants/:restaurantId/kds/menu/:itemId/availability`             |  Bearer (Kitchen/Mgr)  | Toggle a dish's 86 availability status directly from the Kitchen Display System portal (`ordering` module + `RESTAURANT_KITCHEN_ROLES`).                                                                                                                     |
| `DELETE` | `/admin/restaurants/:restaurantId/tables/:tableId`                           | Bearer (Admin/Manager) | Soft delete a dining table and deactivate all associated QR tokens.                                                                                                                                                                                          |
| `GET`    | `/admin/restaurants/:restaurantId/settings`                                  | Bearer (Admin/Manager) | Retrieve establishment settings (`adminLayout`, presets, toggles) and active SaaS subscription/plan details.                                                                                                                                                 |
| `PUT`    | `/admin/restaurants/:restaurantId/settings`                                  | Bearer (Admin/Manager) | Field-wise partial updates to establishment settings, tip presets, experience toggles, and navigation layout (`pill` \| `sidebar`).                                                                                                                          |
| `POST`   | `/admin/restaurants/:restaurantId/places-search`                             | Bearer (Admin/Manager) | Search Google Places URL/profile for verified review link discovery (`reviews` module).                                                                                                                                                                      |
| `GET`    | `/admin/restaurants/:restaurantId/impersonation-requests/pending`            |  Bearer (Admin/Owner)  | List pending Company Portal impersonation consent requests awaiting restaurant owner approval.                                                                                                                                                               |
| `POST`   | `/admin/restaurants/:restaurantId/impersonation-requests/:requestId/respond` |  Bearer (Admin/Owner)  | Approve or deny a Company Portal support impersonation request.                                                                                                                                                                                              |
| `GET`    | `/admin/restaurants/:restaurantId/analytics`                                 | Bearer (Admin/Manager) | Module-aware aggregated metrics: scans, staff views, tips initiated, review taps, ordering sales/SLA/top dishes/conversion funnel, and timeline.                                                                                                             |
| `GET`    | `/admin/restaurants/:restaurantId/analytics/export`                          | Bearer (Admin/Manager) | RFC 4180 CSV export (`type=tips\|orders\|dishes`) sanitized against CWE-1236 formula injection.                                                                                                                                                              |
| `GET`    | `/admin/restaurants/:restaurantId/support/tickets`                           | Bearer (Admin/Manager) | List restaurant support tickets (`GET/POST` create, `GET/:ticketId` detail).                                                                                                                                                                                 |
| `GET`    | `/admin/restaurants/:restaurantId/menu`                                      | Bearer (Admin/Manager) | Fetch categories and hydrated dishes with modifier groups & recipe links (`ordering` module required).                                                                                                                                                       |
| `POST`   | `/admin/restaurants/:restaurantId/menu/categories`                           | Bearer (Admin/Manager) | Create menu category; also `GET` list, `PATCH /reorder`, `PATCH /:categoryId`, `DELETE /:categoryId` (returns `409 CATEGORY_HAS_ITEMS` if non-empty).                                                                                                        |
| `POST`   | `/admin/restaurants/:restaurantId/menu/items`                                | Bearer (Admin/Manager) | Create dish with paise pricing, dietary type, modifier groups, and recipe ingredients; also `GET`, `GET /:itemId`, `PATCH /:itemId`, `PATCH /:itemId/availability`, `DELETE /:itemId` (`ordering` module required).                                          |
| `GET`    | `/admin/restaurants/:restaurantId/inventory`                                 | Bearer (Admin/Manager) | List ingredient ledger with low-stock summary; also `POST` create, `PATCH /:inventoryId`, `POST /:inventoryId/adjust` atomic delta, `DELETE /:inventoryId` (`ordering` module required).                                                                     |
| `GET`    | `/admin/restaurants/:restaurantId/loyalty`                                   | Bearer (Admin/Manager) | Fetch loyalty program configuration, active perks, and anonymized opt-in summary metrics; also `PATCH /loyalty/program`, `POST /loyalty/rewards`, `PATCH /loyalty/rewards/:rewardId`, `DELETE /loyalty/rewards/:rewardId` (`ordering` module required).      |
| `POST`   | `/admin/restaurants/:restaurantId/media/upload`                              | Bearer (Admin/Manager) | Upload multipart food image (`file`, max 5 MB), inspect magic bytes, strip EXIF, convert to WebP (`image/webp`), and store to S3/MinIO or dev media folder (`ordering` module required); served publicly at `GET /public/media/:restaurantId/:filename`.     |
| `GET`    | `/admin/restaurants/:restaurantId/audit`                                     |  Bearer (Admin/Owner)  | Query immutable audit logs for this restaurant.                                                                                                                                                                                                              |

### Admin Analytics (`GET /api/v1/admin/restaurants/:restaurantId/analytics`)

- **Query Parameters**:
  - `startDate` (optional, ISO-8601 or `YYYY-MM-DD`): defaults to 30 calendar days prior in the target timezone.
  - `endDate` (optional, ISO-8601 or `YYYY-MM-DD`): defaults to now.
  - `tz` (optional IANA timezone identifier, e.g. `Asia/Kolkata`): defaults to `APP_TIMEZONE` (`Asia/Kolkata`). Controls `00:00:00.000`–`23:59:59.999` local midnight boundaries for `YYYY-MM-DD` filters and daily timeline bucketing (invalid values return `422 Unprocessable Entity`).
- **Module-Aware Fields**:
  - `enabledModules` (`PlanModuleKey[]`): Resolved live module entitlements for the restaurant.
  - `orderingSummary`, `kitchenSla`, `topDishes` (top 10 non-cancelled dishes ranked by revenue), and `ordersCount` / `salesVolumePaise` / `paidSalesPaise` daily timeline fields are populated when `ordering` is enabled.
  - `conversionInsights` (same-day table-matched dine-in order-to-tip metrics) is populated when both `ordering` and `tipping` are enabled.
- **Response `200 OK`** (when all modules enabled; ordering fields are omitted if `ordering` is disabled):

```json
{
  "dateRange": {
    "startDate": "2026-10-01T00:00:00.000Z",
    "endDate": "2026-10-31T23:59:59.999Z"
  },
  "enabledModules": ["tipping", "reviews", "ordering"],
  "metrics": {
    "scans": 1429,
    "staffViews": 984,
    "tipsInitiatedCount": 432,
    "tipsInitiatedVolumeInr": 34850,
    "reviewTaps": 187
  },
  "orderingSummary": {
    "totalOrders": 64,
    "cancelledOrdersCount": 3,
    "paidOrdersCount": 58,
    "unpaidOrdersCount": 6,
    "dineInOrdersCount": 50,
    "takeawayOrdersCount": 14,
    "grossSalesPaise": 9600000,
    "paidSalesPaise": 8700000,
    "taxTotalPaise": 457100,
    "averageOrderValuePaise": 150000
  },
  "kitchenSla": {
    "measuredOrdersCount": 60,
    "avgPrepMinutes": 10.5,
    "p95PrepMinutes": 18.2,
    "warnThresholdMinutes": 12,
    "criticalThresholdMinutes": 20,
    "withinWarnCount": 48,
    "warnCount": 9,
    "criticalBreachCount": 3,
    "slaCompliancePercent": 95
  },
  "topDishes": [
    {
      "menuItemId": "22222222-2222-2222-2222-222222222222",
      "itemName": "Truffle Butter Naan",
      "dietaryType": "veg",
      "quantitySold": 84,
      "orderCount": 52,
      "revenuePaise": 2520000
    }
  ],
  "conversionInsights": {
    "dineInOrdersCount": 50,
    "sameDayTableMatchedTipsCount": 18,
    "dineInTipConversionPercent": 36,
    "overallOrderToTipPercent": 28.1,
    "scansToOrderConversionPercent": 4.5
  },
  "dailyTimeline": [
    {
      "date": "2026-10-30",
      "scans": 48,
      "staffViews": 32,
      "tipsInitiatedCount": 15,
      "tipsInitiatedVolumeInr": 1250,
      "reviewTaps": 7,
      "ordersCount": 12,
      "salesVolumePaise": 1800000,
      "paidSalesPaise": 1650000
    }
  ],
  "staffBreakdown": [
    {
      "staffId": "33333333-3333-3333-3333-333333333333",
      "displayName": "Rahul Sharma",
      "roleLabel": "Head Captain",
      "tipsInitiatedCount": 180,
      "tipsInitiatedVolumeInr": 16500,
      "averageTipInr": 92
    }
  ]
}
```

### Admin Analytics CSV Export (`GET /api/v1/admin/restaurants/:restaurantId/analytics/export`)

- **Query Parameters**:
  - `startDate`, `endDate`, `tz` (optional IANA timezone identifier; defaults to `APP_TIMEZONE`)
  - `type` (optional): `'tips' | 'orders' | 'dishes'`. Defaults to `'tips'` when `tipping` is enabled, or `'orders'` on ordering-only plans. Requests for `'tips'` without `tipping` or `'orders'`/`'dishes'` without `ordering` return `403 Forbidden` (`MODULE_NOT_INCLUDED`).
- **Response `200 OK`**: `Content-Type: text/csv; charset=utf-8` stream adhering to RFC 4180 with CWE-1236 formula neutralization (`=`, `+`, `-`, `@`, `\t`, `\r` prefix escaping).
- **Headers**:
  - `type=tips`: `Content-Disposition: attachment; filename="tiptable-tips-initiated-<restaurantId>-<YYYY-MM-DD>.csv"`
  - `type=orders`: `Content-Disposition: attachment; filename="glup-orders-revenue-<restaurantId>-<YYYY-MM-DD>.csv"`
  - `type=dishes`: `Content-Disposition: attachment; filename="glup-top-dishes-<restaurantId>-<YYYY-MM-DD>.csv"`

### Tenant Audit Logs (`GET /api/v1/admin/restaurants/:restaurantId/audit`)

- **Query Parameters**:
  - `limit` (optional, default 50, max 100)
  - `offset` (optional, default 0)
  - `entityType` (optional): `staff`, `restaurant`, `qr_token`, `table`
- **Response `200 OK`**:

```json
{
  "logs": [
    {
      "id": "99999999-9999-9999-9999-999999999999",
      "restaurantId": "11111111-1111-1111-1111-111111111111",
      "actorId": "33333333-3333-3333-3333-333333333333",
      "actorType": "restaurant_user",
      "actorName": "Sameer Seth",
      "actorEmail": "owner@bombaycanteen.com",
      "action": "STAFF_CREATED",
      "entityType": "staff",
      "entityId": "44444444-4444-4444-4444-444444444444",
      "beforeState": null,
      "afterState": {
        "displayName": "Aarav Patel",
        "roleLabel": "Captain"
      },
      "ipAddress": "127.0.0.1",
      "userAgent": "Mozilla/5.0",
      "createdAt": "2026-11-01T10:00:00.000Z"
    }
  ],
  "pagination": {
    "limit": 50,
    "offset": 0,
    "count": 1
  }
}
```

---

## 5. Company Portal Endpoints (`/api/v1/portal`)

| Method   | Path                                        |          Auth          | Description                                                                                                                                           |
| :------- | :------------------------------------------ | :--------------------: | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/portal/auth/login`                        |          None          | Platform staff email + password login (IP allowlist checked).                                                                                         |
| `POST`   | `/portal/auth/refresh`                      |         Cookie         | Rotate portal refresh token and return new 15m access token.                                                                                          |
| `GET`    | `/portal/auth/me`                           |    Bearer (Portal)     | Retrieve currently authenticated platform staff profile.                                                                                              |
| `POST`   | `/portal/auth/logout`                       |    Bearer (Portal)     | Invalidate portal session and clear refresh cookie.                                                                                                   |
| `POST`   | `/portal/auth/mfa/verify`                   |       Temp Token       | Mandatory TOTP MFA challenge.                                                                                                                         |
| `GET`    | `/portal/restaurants`                       |    Bearer (Portal)     | Search and filter all restaurants across the platform.                                                                                                |
| `POST`   | `/portal/restaurants`                       |  Bearer (Super Admin)  | Onboard and provision a new restaurant tenant with owner & QR.                                                                                        |
| `GET`    | `/portal/restaurants/:id`                   |    Bearer (Portal)     | Retrieve full restaurant profile with staff, tables count, and `enabledModules`.                                                                      |
| `PUT`    | `/portal/restaurants/:id/entitlements`      |  Bearer (Super Admin)  | Customize contracted modules, duration, and optional override pricing for a tenant.                                                                   |
| `PATCH`  | `/portal/restaurants/:id/status`            |  Bearer (Super Admin)  | Suspend or reactivate restaurant account with audit reason.                                                                                           |
| `DELETE` | `/portal/restaurants/:id`                   |  Bearer (Super Admin)  | Soft-delete restaurant and invalidate access.                                                                                                         |
| `GET`    | `/portal/groups`                            |    Bearer (Portal)     | List hospitality brand groups with linked outlet and membership counts (`M12-T03`).                                                                   |
| `POST`   | `/portal/restaurants/:id/group-link`        |  Bearer (Super Admin)  | Link or reassign a restaurant tenant to an existing (`groupId`) or newly created (`groupName`) hospitality group (`PortalLinkRestaurantGroupSchema`). |
| `POST`   | `/portal/restaurants/:id/impersonate`       |    Bearer (Support)    | Generate temporary support delegation token with full audit trail.                                                                                    |
| `GET`    | `/portal/metrics`                           |         Bearer         | Global system metrics, MRR, active scans, and health aggregates.                                                                                      |
| `GET`    | `/portal/billing/modules`                   |    Bearer (Portal)     | Retrieve configurable module catalog prices & duration discount tiers.                                                                                |
| `PATCH`  | `/portal/billing/modules/:key`              |  Bearer (Super Admin)  | Update base monthly price, label, or availability for a module (`tipping` \| `reviews` \| `ordering`).                                                |
| `PATCH`  | `/portal/billing/discounts/:durationMonths` |  Bearer (Super Admin)  | Update percentage discount or label for a commitment interval (`1`, `3`, `6`, `12`).                                                                  |
| `GET`    | `/portal/billing/plans`                     |    Bearer (Portal)     | List active platform subscription plan tiers and included modules.                                                                                    |
| `POST`   | `/portal/billing/plans`                     |  Bearer (Super Admin)  | Create a new preset plan bundle combining selected modules and duration.                                                                              |
| `PATCH`  | `/portal/billing/plans/:id`                 |  Bearer (Super Admin)  | Update plan pricing, included `enabledModules`, and active status with audit log.                                                                     |
| `DELETE` | `/portal/billing/plans/:id`                 |  Bearer (Super Admin)  | Delete or safely deactivate plan preserving grandfathered terms.                                                                                      |
| `GET`    | `/portal/billing/subscriptions`             |    Bearer (Portal)     | List restaurant subscriptions with joined plan and status.                                                                                            |
| `GET`    | `/portal/billing/invoices`                  |    Bearer (Portal)     | Paginated invoices ledger with status/restaurant filtering.                                                                                           |
| `POST`   | `/portal/billing/invoices`                  | Bearer (Finance/Admin) | Generate and issue an invoice for a dining establishment.                                                                                             |
| `PATCH`  | `/portal/billing/invoices/:id/status`       | Bearer (Finance/Admin) | Update invoice payment state (`mark_paid`, `void`).                                                                                                   |
| `POST`   | `/portal/billing/auto-suspend-check`        | Bearer (Finance/Admin) | Run 7-day grace period sweep to auto-suspend delinquent accounts.                                                                                     |
| `GET`    | `/portal/leads`                             |         Bearer         | Review incoming landing demo requests and update pipeline status.                                                                                     |
| `GET`    | `/portal/leads/:id`                         |         Bearer         | View single lead contact and discussion details.                                                                                                      |
| `PATCH`  | `/portal/leads/:id/status`                  |    Bearer (Support)    | Update lead status (`contacted`, `demo_scheduled`, `won`, `lost`).                                                                                    |
| `POST`   | `/public/leads`                             |          None          | Inbound landing page demo request form submission.                                                                                                    |
| `GET`    | `/portal/system/health`                     |    Bearer (Portal)     | Live operational status of API, database, redis, and queues.                                                                                          |
| `GET`    | `/portal/system/feature-flags`              |    Bearer (Portal)     | List all tenant-specific feature flag overrides.                                                                                                      |
| `POST`   | `/portal/system/feature-flags`              |  Bearer (Super Admin)  | Create or upsert a per-restaurant feature flag override.                                                                                              |
| `PATCH`  | `/portal/system/feature-flags/:id`          |  Bearer (Super Admin)  | Toggle or update an existing feature flag override.                                                                                                   |
| `DELETE` | `/portal/system/feature-flags/:id`          |  Bearer (Super Admin)  | Remove a per-restaurant feature flag override.                                                                                                        |
| `GET`    | `/portal/audit-logs`                        |  Bearer (Super Admin)  | Search immutable platform-wide audit log.                                                                                                             |

### Platform Restaurant Management Contracts

#### Search & List Restaurants (`GET /api/v1/portal/restaurants`)

- **Query Parameters**:
  - `search` (optional string): Case-insensitive match on name or slug.
  - `status` (optional): `all` (default), `active`, `grace_period`, `past_due`, `cancelled`, `unpaid`, `suspended`.
  - `limit` (optional integer, default 20, max 100).
  - `offset` (optional integer, default 0).
- **Response `200 OK`**:

```json
{
  "restaurants": [
    {
      "id": "11111111-1111-1111-1111-111111111111",
      "name": "The Bombay Canteen",
      "slug": "the-bombay-canteen",
      "googleReviewUrl": "https://maps.app.goo.gl/tbc123",
      "isSuspended": false,
      "suspensionReason": null,
      "createdAt": "2026-11-01T10:00:00.000Z",
      "updatedAt": "2026-11-01T10:00:00.000Z"
    }
  ],
  "pagination": {
    "limit": 20,
    "offset": 0,
    "total": 1
  }
}
```

#### Onboard Restaurant (`POST /api/v1/portal/restaurants`)

- **Role Requirement**: `super_admin` (`403 Forbidden` for support role).
- **Request Body**:

```json
{
  "name": "The Bombay Canteen",
  "establishmentType": "casual_dining",
  "city": "Mumbai",
  "state": "Maharashtra",
  "country": "India",
  "slug": "the-bombay-canteen",
  "googleReviewUrl": "https://maps.app.goo.gl/tbc123",
  "ownerFullName": "Sameer Seth",
  "ownerEmail": "sameer@thebombaycanteen.com",
  "ownerPassword": "SecurePassword123!"
}
```

- **Response `201 Created`**:

```json
{
  "restaurant": {
    "id": "11111111-1111-1111-1111-111111111111",
    "name": "The Bombay Canteen",
    "slug": "the-bombay-canteen",
    "googleReviewUrl": "https://maps.app.goo.gl/tbc123",
    "isSuspended": false,
    "createdAt": "2026-11-06T10:00:00.000Z"
  },
  "owner": {
    "id": "22222222-2222-2222-2222-222222222222",
    "email": "sameer@thebombaycanteen.com",
    "fullName": "Sameer Seth",
    "role": "owner"
  },
  "rootQrToken": "9a7f3b8c2d1e0f4a..."
}
```

#### Update Restaurant Status (`PATCH /api/v1/portal/restaurants/:id/status`)

- **Role Requirement**: `super_admin`.
- **Request Body**:

```json
{
  "action": "suspend",
  "reason": "Overdue monthly subscription invoice"
}
```

- **Response `200 OK`**:

```json
{
  "restaurant": {
    "id": "11111111-1111-1111-1111-111111111111",
    "isSuspended": true,
    "suspensionReason": "Overdue monthly subscription invoice",
    "updatedAt": "2026-11-06T10:00:00.000Z"
  }
}
```

#### Soft-Delete Restaurant (`DELETE /api/v1/portal/restaurants/:id`)

- **Role Requirement**: `super_admin`.
- **Response `200 OK`**:

```json
{
  "message": "Restaurant soft-deleted successfully",
  "restaurantId": "11111111-1111-1111-1111-111111111111"
}
```

#### Support Impersonation Session (`POST /api/v1/portal/restaurants/:id/impersonate`)

- **Role Requirement**: `super_admin`, `support` (`403 Forbidden` for finance).
- **Security & Audit**: Generates a 1-hour ephemeral Admin JWT with `isImpersonated: true` and logs `IMPERSONATION_STARTED` event with actor and target context.
- **Request Body** (optional):

```json
{
  "reason": "Live customer support onboarding assistance (Ticket #4021)"
}
```

- **Response `200 OK`**:

```json
{
  "impersonationToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "expiresInSeconds": 3600,
  "restaurant": {
    "id": "11111111-1111-1111-1111-111111111111",
    "name": "The Bombay Canteen",
    "slug": "the-bombay-canteen",
    "isSuspended": false
  },
  "impersonator": {
    "id": "99999999-9999-9999-9999-999999999999",
    "email": "support@glup.in",
    "role": "support"
  }
}
```

#### Request Impersonation Access with Restaurant Consent (`POST /api/v1/portal/restaurants/:id/impersonation-request`)

- **Role Requirement**: `super_admin`, `support`.
- **Purpose**: Creates a pending support access request requiring explicit approval from the restaurant administrator. Sets a 5-minute approval window. Logs `IMPERSONATION_REQUESTED` event.
- **Request Body** (optional):

```json
{
  "reason": "Ticket #4021 - Staff onboarding assistance"
}
```

- **Response `201 Created`**:

```json
{
  "requestId": "33333333-3333-3333-3333-333333333333",
  "status": "pending",
  "restaurantName": "The Bombay Canteen",
  "expiresAt": "2026-11-24T15:20:00.000Z",
  "reason": "Ticket #4021 - Staff onboarding assistance"
}
```

#### Poll Impersonation Request Status (`GET /api/v1/portal/impersonation-requests/:requestId`)

- **Role Requirement**: `super_admin`, `support`.
- **Purpose**: Returns the real-time consent status (`pending`, `approved`, `declined`, `expired`, `revoked`). Once approved, delivers the 1-hour delegated admin session token. Polled during active session to auto-close if revoked.
- **Response `200 OK`**:

```json
{
  "id": "33333333-3333-3333-3333-333333333333",
  "status": "approved",
  "reason": "Ticket #4021 - Staff onboarding assistance",
  "impersonationToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "expiresAt": "2026-11-24T15:20:00.000Z",
  "respondedAt": "2026-11-24T15:16:30.000Z"
}
```

#### End Impersonation Session (`POST /api/v1/portal/impersonation-requests/:requestId/end`)

- **Role Requirement**: `super_admin`, `support`.
- **Purpose**: Terminates an active impersonation session from the platform portal side, marks status as `revoked`, and logs `IMPERSONATION_REVOKED`.
- **Response `200 OK`**:

```json
{
  "message": "Support access session ended",
  "status": "revoked"
}
```

#### Fetch Pending Impersonation Request & Active Access (`GET /api/v1/admin/restaurants/:restaurantId/impersonation-requests/pending`)

- **Role Requirement**: `admin` (tenant scoped).
- **Purpose**: Polled by active restaurant sessions to detect incoming support access requests, display the approval modal, and monitor active support sessions for revocation.
- **Response `200 OK`**:

```json
{
  "pendingRequest": {
    "id": "33333333-3333-3333-3333-333333333333",
    "impersonatorEmail": "support@glup.in",
    "reason": "Ticket #4021 - Staff onboarding assistance",
    "expiresAt": "2026-11-24T15:20:00.000Z",
    "createdAt": "2026-11-24T15:15:00.000Z"
  },
  "activeAccess": {
    "id": "33333333-3333-3333-3333-333333333333",
    "impersonatorEmail": "support@glup.in",
    "reason": "Ticket #4021 - Staff onboarding assistance",
    "respondedAt": "2026-11-24T15:18:00.000Z"
  }
}
```

#### Respond to Impersonation Request (Approve, Decline or Revoke) (`POST /api/v1/admin/restaurants/:restaurantId/impersonation-requests/:requestId/respond`)

- **Role Requirement**: `admin` (tenant scoped).
- **Request Body**:

```json
{
  "action": "approve" // or "decline" or "revoke"
}
```

- **Response `200 OK`**:

```json
{
  "message": "Support access request approved", // or "Support access revoked"
  "status": "approved" // or "declined" or "revoked"
}
```

#### Global Platform Telemetry & Metrics (`GET /api/v1/portal/metrics`)

- **Role Requirement**: `super_admin`, `support`, `finance`.
- **Query Parameters**:
  - `tz` (optional IANA timezone identifier, e.g. `Asia/Kolkata`): defaults to `APP_TIMEZONE` (`Asia/Kolkata`). Sets the `12:00 AM` local midnight cutoff for Today KPIs (`scansToday`, `tipsInitiatedTodayCount`, `tipsInitiatedTodayVolumeInr`, `reviewTapsToday`) and daily `timeline30d` bucketing (invalid values return `422 Unprocessable Entity`).
- **Response `200 OK`**:

```json
{
  "summary": {
    "activeRestaurants": 24,
    "suspendedRestaurants": 2,
    "totalRestaurants": 26,
    "newRestaurants30d": 3,
    "churnedRestaurants": 1,
    "churnRatePercent": 3.7,
    "scansToday": 4892,
    "scansAllTime": 128450,
    "tipsInitiatedTodayCount": 1280,
    "tipsInitiatedTodayVolumeInr": 142800,
    "tipsInitiatedAllTimeCount": 34120,
    "tipsInitiatedAllTimeVolumeInr": 3840000,
    "reviewTapsToday": 842,
    "reviewTapsAllTime": 21500,
    "estimatedMrrInr": 23976,
    "inboundLeadsCount": 7,
    "pendingLeadsCount": 3
  },
  "timeline30d": [
    {
      "date": "2026-11-06",
      "scans": 4892,
      "tipsInitiatedCount": 1280,
      "tipsInitiatedVolumeInr": 142800,
      "reviewTaps": 842
    }
  ]
}
```

#### List Restaurants with Subscription Tiers (`GET /api/v1/portal/restaurants`)

- **Role Requirement**: `super_admin`, `support`, `finance`.
- **Query Parameters**:
  - `status`: `'all' | 'active' | 'grace_period' | 'past_due' | 'cancelled' | 'unpaid' | 'suspended'` (defaults to `'all'`).
  - `planId`: Specific billing plan ID or `'unpaid'` to filter restaurants by their active tier.
  - `search`: Keyword matching restaurant name or URL slug.
  - `limit`: Integer (1-100, default 50).
  - `offset`: Integer (default 0).
- **Response `200 OK`**: Evaluates live status using `subscriptions.status` + `currentPeriodEnd` (+ 48h grace period) returning `subscriptionStatus` (`'active' | 'trial' | 'past_due' | 'cancelled' | 'unpaid'`), `lifecycleStage` (`'active' | 'trial' | 'grace_period' | 'past_due' | 'cancelled' | 'unpaid' | 'suspended'`), `inGracePeriod`, and `gracePeriodEndsAt`.

```json
{
  "restaurants": [
    {
      "id": "11111111-1111-1111-1111-111111111111",
      "name": "The Bombay Canteen",
      "slug": "the-bombay-canteen",
      "logoUrl": null,
      "googleReviewUrl": "https://maps.app.goo.gl/tbc123",
      "tipPresets": [20, 50, 100, 200],
      "minTipInr": 10,
      "maxTipInr": 5000,
      "isActive": true,
      "isSuspended": false,
      "subscriptionStatus": "active",
      "lifecycleStage": "grace_period",
      "inGracePeriod": true,
      "gracePeriodEndsAt": "2026-11-08T10:00:00.000Z",
      "planId": "22222222-2222-2222-2222-222222222222",
      "planName": "Quarterly Growth",
      "planCode": "quarterly",
      "planPriceInr": 2699,
      "planDurationMonths": 3,
      "createdAt": "2026-11-06T10:00:00.000Z"
    }
  ],
  "pagination": { "limit": 50, "offset": 0, "count": 1 }
}
```

#### List Billing Plans (`GET /api/v1/portal/billing/plans`)

- **Role Requirement**: `super_admin`, `support`, `finance`.
- **Query Parameters**:
  - `all`: Boolean string (`true` returns all plans including archived ones).
- **Response `200 OK`**:

```json
{
  "plans": [
    {
      "id": "22222222-2222-2222-2222-222222222222",
      "code": "quarterly",
      "name": "Quarterly Growth",
      "priceInr": 2699,
      "monthlyFeeInr": 899,
      "durationMonths": 3,
      "isActive": true
    }
  ]
}
```

#### Update Billing Plan Pricing (`PATCH /api/v1/portal/billing/plans/:id`)

- **Role Requirement**: `super_admin` (`403 Forbidden` for finance/support).
- **Audit Action**: `PLAN_PRICE_UPDATED` (records before and after pricing state).
- **Request Body**:

```json
{
  "name": "Quarterly Growth Plus",
  "priceInr": 2999,
  "monthlyFeeInr": 999,
  "isActive": true
}
```

- **Response `200 OK`**:

```json
{
  "plan": {
    "id": "22222222-2222-2222-2222-222222222222",
    "code": "quarterly",
    "name": "Quarterly Growth Plus",
    "priceInr": 2999,
    "monthlyFeeInr": 999,
    "durationMonths": 3,
    "isActive": true,
    "updatedAt": "2026-11-10T12:00:00.000Z"
  }
}
```

#### Delete or Deactivate Billing Plan (`DELETE /api/v1/portal/billing/plans/:id`)

- **Role Requirement**: `super_admin` (`403 Forbidden` for finance/support).
- **Audit Action**: `PLAN_DELETED` (records `deletionType: 'hard_deleted'` or `'archived_due_to_subscribers'`).
- **Grandfathered Protection Behavior**:
  - If subscribers currently reference the plan, the plan is safely deactivated (`isActive = false`). Existing subscribers run uninterrupted on that plan until `currentPeriodEnd` (+ 48h grace). When their subscription expires, the deactivated plan is omitted from future onboarding or renewal options (`GET /public/billing/plans` and `POST /admin/billing/onboarding/pay` filter `isActive = true`), prompting them to choose from active plans.
  - If 0 subscribers reference the plan, it is permanently deleted from `billing_plans`.
- **Response `200 OK` (when subscribers exist)**:

```json
{
  "message": "Plan has associated subscription records and was safely deactivated. Existing subscribers will continue until period end.",
  "planId": "22222222-2222-2222-2222-222222222222",
  "action": "deactivated"
}
```

- **Response `200 OK` (when 0 subscribers exist)**:

```json
{
  "message": "Plan successfully deleted.",
  "planId": "22222222-2222-2222-2222-222222222222",
  "action": "deleted"
}
```

#### List Subscriptions with Joined Establishments (`GET /api/v1/portal/billing/subscriptions`)

- **Role Requirement**: `super_admin`, `support`, `finance`.
- **Query Parameters**:
  - `status`: `'all' | 'active' | 'grace_period' | 'past_due' | 'unpaid' | 'trial' | 'cancelled'` (defaults to `'all'`).
  - `planId`: Specific billing plan ID.
  - `search`: Search string matching restaurant name or slug.
- **Response `200 OK`**: Evaluates live subscription expiration (+ 48h grace window) so post-grace rows return `status: 'past_due'` and grace-window rows include `inGracePeriod: true`, `lifecycleStage: 'grace_period'`, and `gracePeriodEndsAt`.

```json
{
  "subscriptions": [
    {
      "id": "sub_12345",
      "restaurantId": "11111111-1111-1111-1111-111111111111",
      "restaurantName": "The Bombay Canteen",
      "restaurantSlug": "the-bombay-canteen",
      "isRestaurantActive": true,
      "isRestaurantSuspended": false,
      "planId": "22222222-2222-2222-2222-222222222222",
      "planName": "Quarterly Growth",
      "planCode": "quarterly",
      "monthlyFeeInr": 899,
      "status": "active",
      "lifecycleStage": "active",
      "inGracePeriod": false,
      "gracePeriodEndsAt": null,
      "currentPeriodStart": "2026-11-01T00:00:00.000Z",
      "currentPeriodEnd": "2027-02-01T00:00:00.000Z"
    }
  ]
}
```

---

## 7. Company Portal Global Audit (`/api/v1/portal/audit`)

Tamper-evident, immutable audit trail strictly tracking operational actions performed by Company Portal staff (`actorType = 'platform_user'`). Tenant-level restaurant actions (such as waitstaff creation or tipping intents) are strictly excluded.

#### List Portal Platform Audits (`GET /api/v1/portal/audit`)

- **Role Requirement**: `super_admin`, `support`, `finance`.
- **Network Requirement**: Protected by `portalIpAllowlist()` in production.
- **Query Parameters**:
  - `action`: Specific audit action filter (e.g. `PLAN_PRICE_UPDATED`, `RESTAURANT_CREATED`, `RESTAURANT_SUSPENDED`, `RESTAURANT_UNSUSPENDED`, `INVOICE_CREATED`, `INVOICE_PAID`, `USER_INVITED`).
  - `actorId`: Specific platform user UUID.
  - `restaurantId`: Filter platform actions targeted at a specific restaurant UUID.
  - `search`: Case-insensitive substring search matching action, actor name, actor email, or restaurant name.
  - `limit`: Number of records per page (default: 50, max: 200).
  - `offset`: Pagination offset (default: 0).
- **Response `200 OK`**:

```json
{
  "logs": [
    {
      "id": "audit-01j7q3b2x8e30k5j4v",
      "action": "PLAN_PRICE_UPDATED",
      "actorId": "usr-portal-1",
      "actorType": "platform_user",
      "actorName": "Super Admin Sumit",
      "actorEmail": "sumit@glup.in",
      "actorRole": "super_admin",
      "entityType": "billing_plan",
      "entityId": "plan-quarterly",
      "restaurantId": null,
      "restaurantName": null,
      "restaurantSlug": null,
      "beforeState": { "priceInr": 2699, "monthlyFeeInr": 900 },
      "afterState": { "priceInr": 2999, "monthlyFeeInr": 1000 },
      "ipAddress": "127.0.0.1",
      "userAgent": "Mozilla/5.0",
      "createdAt": "2026-11-10T12:00:00.000Z"
    }
  ],
  "pagination": {
    "limit": 50,
    "offset": 0,
    "count": 1
  }
}
```

---

## 8. Support & Complaints Management (`/api/v1`)

Centralized ticketing system for restaurant managers to raise issues, complaints, and technical requests, and for Super Admin platform staff to review and resolve them.

### 8.1 Restaurant Admin Support Endpoints

#### List Support Tickets (`GET /api/v1/admin/restaurants/:restaurantId/support/tickets`)

- **Authentication**: JWT Bearer (`admin` realm).
- **Tenant Scoping**: Mandates `restaurantId` match.
- **Query Parameters**:
  - `limit`: Number of tickets (default: 50, max: 100).
  - `offset`: Pagination offset (default: 0).
- **Response `200 OK`**:
  ```json
  {
    "data": [
      {
        "id": "tick_uuid",
        "ticketNumber": "TICK-901234",
        "category": "complaint",
        "priority": "high",
        "status": "open",
        "subject": "Table 4 QR code unreadable",
        "description": "Guests report their phone camera does not recognize the code.",
        "resolutionNote": null,
        "resolvedAt": null,
        "createdAt": "2026-11-20T10:00:00.000Z"
      }
    ],
    "total": 1,
    "limit": 50,
    "offset": 0
  }
  ```

#### Create Support Ticket (`POST /api/v1/admin/restaurants/:restaurantId/support/tickets`)

- **Authentication**: JWT Bearer (`admin` realm).
- **Request Body**:
  ```json
  {
    "category": "complaint",
    "priority": "high",
    "subject": "Table 4 QR code unreadable",
    "description": "Guests report camera cannot scan the code printed at table 4."
  }
  ```
- **Response `201 Created`**: Returns newly created `{ ticket }`.

---

### 8.2 Super Admin Portal Support Endpoints

#### List All Tickets Across Tenants (`GET /api/v1/portal/support/tickets`)

- **Authentication**: JWT Bearer (`portal` realm, roles: `super_admin`, `support`, `finance`).
- **Query Parameters**: `status`, `category`, `priority`, `restaurantId`, `search`, `limit`, `offset`.
- **Response `200 OK`**: Returns `{ data, total, kpis: { open, inProgress, resolved, urgent }, limit, offset }`.

#### Update Ticket & Resolution Note (`PATCH /api/v1/portal/support/tickets/:ticketId`)

- **Authentication**: JWT Bearer (`portal` realm).
- **Request Body**:
  ```json
  {
    "status": "resolved",
    "priority": "urgent",
    "resolutionNote": "Re-generated high-resolution QR placard vector."
  }
  ```
- **Response `200 OK`**: Returns updated `{ ticket }`.

---

## 9. Real-Time Socket.IO Event Hub (`/socket.io`, `M10-T01`)

Mounted onto the primary `apps/api` HTTP server at `SOCKET_IO_PATH` (default `/socket.io`) with optional `@socket.io/redis-adapter` horizontal pub/sub (`SOCKET_IO_REDIS_ENABLED`).

### 9.1 Connection Handshake & Room Authorization

| Audience         | Credentials                                               | Authorized Room(s)                       | Security Rules                                                                                                                         |
| :--------------- | :-------------------------------------------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| **Staff / KDS**  | `auth.token` (or `Authorization: Bearer`) — `admin` realm | `restaurant:<restaurantId>`              | Verifies JWT, live impersonation status, `RESTAURANT_ORDER_VIEW_ROLES`, active plan, and `ordering` module access; cross-tenant denied |
| **Diner Table**  | `auth.qrToken` (active table QR token)                    | `diner:table:<restaurantId>:<tableId>`   | Verifies active table + `ordering` module entitlement; strictly blocked from `restaurant:<id>` and other tables' rooms                 |
| **Portal Realm** | `portal` JWT                                              | _Rejected at handshake_ (`UNAUTHORIZED`) | Platform portal accounts must use consented support impersonation inside the tenant context                                            |

### 9.2 Client -> Server Events (`@tiptable/shared`)

- `room:join` (`{ room }`): Re-authorizes room requests strictly against the authenticated tenant/table binding; rejects cross-tenant targets with `{ ok: false, code: 'FORBIDDEN_CROSS_TENANT' }`.
- `telemetry:ping` (`{ clientSentAtMs }`): Returns `{ ok: true, clientSentAtMs, serverReceivedAtMs, serverEmittedAt }` for RTT checks.
- `auth:refresh` (`{ token }`): Re-verifies rotated staff access JWTs in-band; disconnects immediately on tenant mismatch or token revocation.

### 9.3 Server -> Client Event Envelopes

All operational events wrap payloads in `RealtimeEventEnvelope<T>` (`{ eventId, restaurantId, emittedAt, emittedAtMs, payload }`):

- **Connection**: `realtime:connected` (`{ socketId, audience, restaurantId, tableId, room, connectedAt }`).
- **Orders & KDS**: `order:created`, `order:status_changed`, `order:item_status_changed`, `order:payment_updated` (`counter` | `razorpay_verify` | `razorpay_webhook`), `order:cancelled`.
- **Menu & Stock 86**: `menu:item_availability_changed` (`source: 'admin' | 'auto_stock_86'`), `menu:catalog_updated` (staff `restaurant:<id>` room only).
- **Tables & Waiter Calls**: `table:session_updated`, `table:config_updated` (staff `restaurant:<id>` room only), `waiter_call:created`, `waiter_call:updated`.
- **Platform Telemetry (`GET /api/v1/portal/system/health`)**: Returns `components.realtime` (`status`, `adapter`, `redisAdapterConfigured`, `connectedSockets`, `staffSockets`, `dinerSockets`, `activeRestaurantRooms`, `eventsEmitted`, `emitErrors`, `crossTenantJoinRejections`, `avgEmitLatencyMs`, `p95EmitLatencyMs`, `lastEventAt`).
