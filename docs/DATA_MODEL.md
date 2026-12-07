# TipTable Database Data Model & Tenancy Specifications

This document defines the PostgreSQL 16 relational data model managed via **Drizzle ORM**. It details table schemas, column types, relationships, indexes, constraints, multi-tenancy isolation policies, and DPDP Act compliance rules.

---

## 1. Core Tenancy & Schema Rules

1. **Primary Keys**: All primary keys are `UUID` (generated via UUIDv7 or `gen_random_uuid()`) to eliminate enumeration attacks and preserve sequential insert performance.
2. **Multi-Tenancy Invariant**:
   - All tenant-scoped child tables link via `restaurant_id UUID REFERENCES restaurants(id) ON DELETE CASCADE` (`NOT NULL` on operational tables; nullable on `audit_logs` and `sessions` for platform-level entries).
   - All Drizzle queries in `apps/api/src/repositories` parameterize `WHERE restaurant_id = :tenant_id` AND wrap operations via `withTenantContext(restaurantId, ...)`.
   - PostgreSQL Row-Level Security (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`) is enforced across all 27 tenant tables (`restaurants`, `restaurant_users`, `staff`, `tables`, `qr_tokens`, `tip_intents`, `review_taps`, `page_events`, `subscriptions`, `invoices`, `feature_flags`, `impersonation_requests`, `support_tickets`, `audit_logs`, `sessions`, `categories`, `menu_items`, `modifier_groups`, `modifier_options`, `inventory_items`, `recipe_ingredients`, `table_sessions`, `waiter_calls`, `orders`, `order_items`, `order_payments`, `payment_webhook_events`) under the non-superuser `tiptable_app` role:
     ```sql
     ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
     ALTER TABLE staff FORCE ROW LEVEL SECURITY;
     CREATE POLICY tenant_isolation_policy ON staff
       FOR ALL
       USING (
         current_setting('app.rls_bypass', true) = 'on'
         OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
       )
       WITH CHECK (
         current_setting('app.rls_bypass', true) = 'on'
         OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
       );
     ```
3. **Audit Trails, Hard Tenant Purge & Staff Soft Deletes**:
   - Restaurants use permanent cascade hard-deletion when purged (`M7-T77` / `M7-T93`). Waitstaff (`staff`) and user accounts (`restaurant_users`, `platform_users`) implement soft deletion via `deleted_at TIMESTAMP WITH TIME ZONE` so historical tip intents and audit records preserve integrity. Queries filter `deleted_at IS NULL`.
   - All tables include `created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL` and `updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL`.
4. **Data Minimization (DPDP Compliance)**:
   - We **never** store customer names, phone numbers, UPI VPAs, payment identifiers, or banking credentials in `tip_intents` or `page_events`.
   - Device information is strictly coarse (e.g., `os: 'Android'`, `browser: 'Chrome'`) without fingerprinting.

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    restaurants ||--o{ restaurant_users : "employs"
    restaurants ||--o{ staff : "employs"
    restaurants ||--o{ tables : "has"
    restaurants ||--o{ qr_tokens : "owns"
    restaurants ||--o{ tip_intents : "records"
    restaurants ||--o{ review_taps : "records"
    restaurants ||--o{ page_events : "tracks"
    restaurants ||--o{ subscriptions : "maintains"
    restaurants ||--o{ invoices : "billed"
    restaurants ||--o{ audit_logs : "audits"
    restaurants ||--o{ feature_flags : "configures"
    restaurants ||--o{ support_tickets : "issues"

    billing_plans ||--o{ subscriptions : "defines (nullable for custom)"
    module_catalog }o--o{ subscriptions : "composed in"
    billing_duration_discounts ||--o{ subscriptions : "discounts"
    subscriptions ||--o{ invoices : "generates"

    staff ||--o{ tip_intents : "receives intent for"
    tables ||--o{ qr_tokens : "identified by"
    tables ||--o{ tip_intents : "placed at"

    restaurant_users ||--o{ sessions : "creates"
    platform_users ||--o{ sessions : "creates"

    restaurants ||--o{ categories : "organizes"
    restaurants ||--o{ menu_items : "serves"
    restaurants ||--o{ inventory_items : "tracks"
    categories ||--o{ menu_items : "contains"
    menu_items ||--o{ modifier_groups : "customized by"
    modifier_groups ||--o{ modifier_options : "offers"
    menu_items ||--o{ recipe_ingredients : "consumes"
    inventory_items ||--o{ recipe_ingredients : "allocated in"

    tables ||--o{ table_sessions : "hosts"
    tables ||--o{ waiter_calls : "raises"
    table_sessions ||--o{ waiter_calls : "tracks"
    restaurants ||--o{ orders : "fulfills"
    table_sessions ||--o{ orders : "accumulates"
    tables ||--o{ orders : "receives"
    orders ||--|{ order_items : "contains"
    menu_items ||--o{ order_items : "ordered as"
    orders ||--o{ order_payments : "settled via"
```

---

## 3. Table Definitions

### 3.1 `restaurants`

Stores restaurant tenant accounts.

```sql
CREATE TABLE restaurants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(100) UNIQUE NOT NULL,
    logo_url TEXT, -- In-browser canvas crop base64 data URL or external asset URL (Postgres TOAST-compressed)
    google_review_url VARCHAR(1024) NOT NULL,
    tip_presets INT[] DEFAULT '{20, 50, 100, 200}' NOT NULL,
    min_tip_inr INT DEFAULT 1 NOT NULL,
    max_tip_inr INT DEFAULT 10000 NOT NULL,
    tipping_enabled BOOLEAN DEFAULT TRUE NOT NULL,
    reviews_enabled BOOLEAN DEFAULT TRUE NOT NULL,
    admin_layout VARCHAR(20) DEFAULT 'pill' NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    is_suspended BOOLEAN DEFAULT FALSE NOT NULL,
    suspension_reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    CONSTRAINT check_tip_bounds CHECK (min_tip_inr > 0 AND max_tip_inr >= min_tip_inr)
);

CREATE INDEX idx_restaurants_slug ON restaurants(slug);
CREATE INDEX idx_restaurants_active ON restaurants(is_active) WHERE is_suspended = FALSE;
```

### 3.2 `restaurant_users`

Multi-role restaurant team and shift accounts (`admin`, `manager`, `waiter`, `kitchen`, preserving `'owner'` as an equivalent administrative alias). Supports password+TOTP login (with email) and/or tenant-scoped `staff_code` + Argon2id 4–6 digit shift PIN authentication (`M8-T03`).

```sql
CREATE TABLE restaurant_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    email VARCHAR(255),
    staff_code VARCHAR(32), -- Tenant-scoped login identifier for shift accounts (waiter/kitchen)
    password_hash VARCHAR(255), -- Argon2id (nullable for PIN-only shift staff)
    pin_hash VARCHAR(255), -- Argon2id 4-6 digit shift PIN (nullable)
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(50) DEFAULT 'admin' NOT NULL, -- 'admin' | 'owner' | 'manager' | 'waiter' | 'kitchen'
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    totp_secret_encrypted VARCHAR(512),
    totp_enabled BOOLEAN DEFAULT FALSE NOT NULL,
    totp_recovery_codes_hash TEXT[],
    failed_login_attempts INT DEFAULT 0 NOT NULL,
    locked_until TIMESTAMP WITH TIME ZONE,
    last_login_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    deleted_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT uq_restaurant_user_email UNIQUE (email),
    CONSTRAINT uq_restaurant_users_tenant_staff_code UNIQUE (restaurant_id, staff_code)
);

CREATE INDEX idx_restaurant_users_lookup ON restaurant_users(email) WHERE deleted_at IS NULL;
CREATE INDEX idx_restaurant_users_tenant_role ON restaurant_users(restaurant_id, role) WHERE deleted_at IS NULL;
```

### 3.3 `platform_users`

Internal platform operators (TipTable staff only).

```sql
CREATE TABLE platform_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL, -- Argon2id
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL, -- 'super_admin', 'support', 'finance'
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    totp_secret_encrypted VARCHAR(512) NOT NULL,
    totp_enabled BOOLEAN DEFAULT TRUE NOT NULL,
    totp_recovery_codes_hash TEXT[],
    allowed_ips CIDR[], -- Optional IP allowlist
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    deleted_at TIMESTAMP WITH TIME ZONE
);
```

### 3.4 `sessions`

Unified session tracking for rotating refresh tokens.

```sql
CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_type VARCHAR(50) NOT NULL, -- 'restaurant_user', 'platform_user'
    user_id UUID NOT NULL,
    restaurant_id UUID REFERENCES restaurants(id) ON DELETE CASCADE, -- NULL for platform_users
    refresh_token_hash VARCHAR(128) UNIQUE NOT NULL, -- SHA-256 of token
    family_id UUID NOT NULL, -- Token rotation family
    ip_address INET,
    user_agent TEXT,
    is_revoked BOOLEAN DEFAULT FALSE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_sessions_family ON sessions(family_id);
CREATE INDEX idx_sessions_lookup ON sessions(user_type, user_id) WHERE is_revoked = FALSE;
```

### 3.5 `staff`

Waitstaff who receive tips directly into their personal bank accounts via UPI.

```sql
CREATE TABLE staff (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    display_name VARCHAR(100) NOT NULL,
    role_label VARCHAR(100) DEFAULT 'Server' NOT NULL,
    photo_url TEXT, -- In-browser canvas crop base64 data URL or external asset URL (Postgres TOAST-compressed)
    vpa_encrypted TEXT NOT NULL, -- AES-256-GCM ciphertext
    vpa_iv VARCHAR(64) NOT NULL, -- 12-byte IV base64
    vpa_tag VARCHAR(64) NOT NULL, -- 16-byte Auth Tag base64
    vpa_masked VARCHAR(50) NOT NULL, -- e.g., 'j***@okaxis' for safe admin UI display
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    is_on_shift BOOLEAN DEFAULT TRUE NOT NULL,
    consent_recorded_at TIMESTAMP WITH TIME ZONE NOT NULL, -- DPDP compliance
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_staff_tenant_active ON staff(restaurant_id, is_active) WHERE deleted_at IS NULL;
```

### 3.6 `tables`

Physical tables in a restaurant.

```sql
CREATE TABLE tables (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    table_number VARCHAR(50) NOT NULL,
    section_name VARCHAR(100),
    seats INT DEFAULT 2 NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    is_reserved BOOLEAN DEFAULT FALSE NOT NULL,
    reservation_name VARCHAR(120),
    reservation_party_size INT,
    reservation_time VARCHAR(50),
    reservation_note VARCHAR(250),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    CONSTRAINT uq_restaurant_table_number UNIQUE (restaurant_id, table_number)
);

CREATE INDEX idx_tables_restaurant ON tables(restaurant_id) WHERE is_active = TRUE;
```

### 3.7 `qr_tokens`

Cryptographic lookup tokens embedded in printed table QR codes.

```sql
CREATE TABLE qr_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    table_id UUID REFERENCES tables(id) ON DELETE SET NULL,
    token VARCHAR(128) UNIQUE NOT NULL, -- High-entropy URL-safe base64
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    rotated_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_qr_tokens_lookup ON qr_tokens(token) WHERE is_active = TRUE;
CREATE INDEX idx_qr_tokens_restaurant ON qr_tokens(restaurant_id);
```

### 3.8 `tip_intents`

Recorded when a diner initiates a tip via the "Spread happiness" button.

> [!IMPORTANT]
> **Diner Anonymity Invariant**: Diners are 100% anonymous. TipTable never requests, captures, or persists diner names, phone numbers, email addresses, or payment card details. Only coarse client environment metadata is retained for fraud detection and rate limiting.

```sql
CREATE TABLE tip_intents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    staff_id UUID NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
    table_id UUID REFERENCES tables(id) ON DELETE SET NULL,
    amount_inr INT NOT NULL,
    status VARCHAR(50) DEFAULT 'initiated' NOT NULL, -- 'initiated' (cannot confirm settle)
    device_os VARCHAR(50), -- e.g., 'Android', 'iOS'
    device_browser VARCHAR(50), -- e.g., 'Chrome', 'Safari'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    CONSTRAINT check_positive_amount CHECK (amount_inr > 0)
);

CREATE INDEX idx_tip_intents_tenant_time ON tip_intents(restaurant_id, created_at DESC);
CREATE INDEX idx_tip_intents_staff ON tip_intents(staff_id, created_at DESC);
```

### 3.9 `review_taps`

Logged when a customer taps the "Review us" card or button.

```sql
CREATE TABLE review_taps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    table_id UUID REFERENCES tables(id) ON DELETE SET NULL,
    source VARCHAR(50) NOT NULL, -- 'home_card', 'post_tip_reminder'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_review_taps_tenant_time ON review_taps(restaurant_id, created_at DESC);
```

### 3.10 `page_events`

Aggregate telemetry (QR scans, staff menu views).

```sql
CREATE TABLE page_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    table_id UUID REFERENCES tables(id) ON DELETE SET NULL,
    event_type VARCHAR(50) NOT NULL, -- 'qr_scan', 'staff_view'
    device_os VARCHAR(50),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_page_events_tenant_time ON page_events(restaurant_id, event_type, created_at DESC);
```

### 3.11 `leads`

Demo requests and inquiries from the public landing site.

```sql
CREATE TABLE leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    phone VARCHAR(50) NOT NULL,
    restaurant_name VARCHAR(255) NOT NULL,
    city VARCHAR(100) NOT NULL,
    notes TEXT,
    status VARCHAR(50) DEFAULT 'new' NOT NULL, -- 'new', 'contacted', 'demo_scheduled', 'won', 'lost'
    captcha_verified BOOLEAN DEFAULT FALSE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_leads_status ON leads(status, created_at DESC);
```

### 3.12 `module_catalog`, `billing_duration_discounts`, `billing_plans`, `subscriptions`, & `invoices`

Modular SaaS pricing catalog, commitment discount tiers, preset bundles, custom tenant subscriptions, and invoices.

```sql
CREATE TABLE module_catalog (
    key VARCHAR(50) PRIMARY KEY, -- 'tipping', 'reviews', 'ordering'
    name VARCHAR(100) NOT NULL,
    description VARCHAR(500) NOT NULL,
    monthly_price_inr INT NOT NULL,
    included_capabilities JSONB DEFAULT '[]'::jsonb NOT NULL,
    sort_order INT DEFAULT 0 NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE TABLE billing_duration_discounts (
    duration_months INT PRIMARY KEY, -- 1, 3, 6, 12
    label VARCHAR(50) NOT NULL,
    discount_percent INT DEFAULT 0 NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL
);

CREATE TABLE billing_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    code VARCHAR(50) UNIQUE NOT NULL, -- 'monthly', 'quarterly', 'semi_annual', 'yearly', 'ordering_tipping_monthly', etc.
    monthly_fee_inr INT NOT NULL,
    price_inr INT DEFAULT 99 NOT NULL,
    duration_months INT DEFAULT 1 NOT NULL,
    enabled_modules JSONB DEFAULT '["tipping","reviews"]'::jsonb NOT NULL,
    is_custom BOOLEAN DEFAULT FALSE NOT NULL,
    max_staff INT,
    max_tables INT,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE TABLE subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID UNIQUE NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    plan_id UUID REFERENCES billing_plans(id), -- NULL for custom modular subscriptions
    enabled_modules JSONB DEFAULT '["tipping","reviews"]'::jsonb NOT NULL,
    custom_plan_name VARCHAR(120),
    custom_price_inr INT,
    custom_monthly_fee_inr INT,
    custom_duration_months INT,
    status VARCHAR(50) DEFAULT 'trial' NOT NULL, -- 'trial', 'active', 'past_due', 'cancelled', 'unpaid'
    trial_ends_at TIMESTAMP WITH TIME ZONE,
    current_period_start TIMESTAMP WITH TIME ZONE NOT NULL,
    current_period_end TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE TABLE invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    subscription_id UUID NOT NULL REFERENCES subscriptions(id),
    invoice_number VARCHAR(100) UNIQUE NOT NULL,
    amount_inr INT NOT NULL,
    status VARCHAR(50) DEFAULT 'unpaid' NOT NULL, -- 'unpaid', 'paid', 'void'
    due_date DATE NOT NULL,
    paid_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);
```

### 3.13 `audit_logs`

Immutable compliance and security audit record.

```sql
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID REFERENCES restaurants(id) ON DELETE CASCADE, -- NULL for platform-only events
    actor_id UUID NOT NULL,
    actor_type VARCHAR(50) NOT NULL, -- 'restaurant_user', 'platform_user', 'system'
    action VARCHAR(100) NOT NULL, -- e.g., 'STAFF_VPA_UPDATED', 'QR_ROTATED', 'SUPPORT_IMPERSONATION_STARTED'
    entity_type VARCHAR(100) NOT NULL,
    entity_id UUID NOT NULL,
    before_state JSONB,
    after_state JSONB,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_audit_logs_restaurant_time ON audit_logs(restaurant_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_id, created_at DESC);
```

### 3.14 `feature_flags`

Per-restaurant configuration flags.

```sql
CREATE TABLE feature_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    key VARCHAR(100) NOT NULL,
    enabled BOOLEAN DEFAULT FALSE NOT NULL,
    config_json JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    CONSTRAINT uq_restaurant_flag_key UNIQUE (restaurant_id, key)
);
```

### 3.15 `impersonation_requests`

Two-way platform support impersonation request and consent tracking.

```sql
CREATE TABLE impersonation_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    impersonator_id UUID NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
    impersonator_email VARCHAR(255) NOT NULL,
    reason TEXT NOT NULL,
    status VARCHAR(20) DEFAULT 'pending' NOT NULL, -- 'pending' | 'approved' | 'declined' | 'expired'
    token TEXT,                                    -- Ephemeral Admin JWT once approved
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,  -- 5-minute consent TTL
    responded_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_impersonation_requests_tenant ON impersonation_requests(restaurant_id);
CREATE INDEX idx_impersonation_requests_status ON impersonation_requests(status);
```

### 3.16 `support_tickets`

Restaurant customer support complaints and technical requests.

```sql
CREATE TABLE support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    created_by_id UUID REFERENCES restaurant_users(id) ON DELETE SET NULL,
    ticket_number VARCHAR(32) NOT NULL UNIQUE,
    category VARCHAR(50) NOT NULL, -- 'complaint' | 'request' | 'technical' | 'billing' | 'other'
    priority VARCHAR(20) DEFAULT 'medium' NOT NULL, -- 'low' | 'medium' | 'high' | 'urgent'
    status VARCHAR(30) DEFAULT 'open' NOT NULL, -- 'open' | 'in_progress' | 'resolved' | 'closed'
    subject VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    assigned_staff_id UUID REFERENCES platform_users(id) ON DELETE SET NULL,
    assigned_staff_email VARCHAR(255),
    resolution_note TEXT,
    resolved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_support_tickets_restaurant ON support_tickets(restaurant_id);
CREATE INDEX idx_support_tickets_status ON support_tickets(status);
CREATE INDEX idx_support_tickets_created_at ON support_tickets(created_at);
```

### 3.17 `categories` (`M8-T04`)

Menu categories scoped per restaurant with ordering and soft deletion.

```sql
CREATE TABLE categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(400),
    image_url TEXT,
    sort_order INT DEFAULT 0 NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_categories_tenant_sort ON categories(restaurant_id, sort_order);
```

### 3.18 `menu_items` (`M8-T04`)

Food & beverage catalog items storing prices strictly as integer **paise** (`base_price_paise`) alongside dietary classification, prep timing, loyalty reward points, and optional item-level stock tracking.

```sql
CREATE TABLE menu_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    category_id UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    image_url TEXT,
    base_price_paise INT NOT NULL,
    dietary_type VARCHAR(20) DEFAULT 'veg' NOT NULL, -- 'veg' | 'non_veg' | 'egg' | 'vegan'
    tags TEXT[] DEFAULT '{}'::text[] NOT NULL,
    prep_time_minutes INT,
    loyalty_points INT DEFAULT 0 NOT NULL,
    track_stock BOOLEAN DEFAULT FALSE NOT NULL,
    stock_quantity INT,
    low_stock_threshold INT DEFAULT 5 NOT NULL,
    is_available BOOLEAN DEFAULT TRUE NOT NULL,
    is_featured BOOLEAN DEFAULT FALSE NOT NULL,
    sort_order INT DEFAULT 0 NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_menu_items_tenant_cat ON menu_items(restaurant_id, category_id);
CREATE INDEX idx_menu_items_tenant_avail ON menu_items(restaurant_id, is_available);
```

### 3.19 `modifier_groups` (`M8-T04`)

Unified customization groups supporting single-select portion sizes and multi-select paid add-ons.

```sql
CREATE TABLE modifier_groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    selection_type VARCHAR(20) DEFAULT 'single' NOT NULL, -- 'single' | 'multiple'
    is_required BOOLEAN DEFAULT FALSE NOT NULL,
    min_select INT DEFAULT 0 NOT NULL,
    max_select INT DEFAULT 1 NOT NULL,
    sort_order INT DEFAULT 0 NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_modifier_groups_item ON modifier_groups(restaurant_id, menu_item_id, sort_order);
```

### 3.20 `modifier_options` (`M8-T04`)

Individual modifier options with signed paise price deltas and per-option availability.

```sql
CREATE TABLE modifier_options (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    modifier_group_id UUID NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    price_delta_paise INT DEFAULT 0 NOT NULL,
    max_qty INT DEFAULT 1 NOT NULL,
    is_default BOOLEAN DEFAULT FALSE NOT NULL,
    is_available BOOLEAN DEFAULT TRUE NOT NULL,
    sort_order INT DEFAULT 0 NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_modifier_options_group ON modifier_options(restaurant_id, modifier_group_id, sort_order);
```

### 3.21 `inventory_items` (`M8-T04`)

Kitchen raw ingredient stock ledger with fixed-scale numeric quantities (`NUMERIC(12, 3)`), threshold alerts, and unit costs in paise.

```sql
CREATE TABLE inventory_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    sku VARCHAR(64),
    unit VARCHAR(20) DEFAULT 'g' NOT NULL, -- 'g' | 'kg' | 'ml' | 'l' | 'pcs' | 'portion'
    current_stock NUMERIC(12, 3) DEFAULT 0.000 NOT NULL,
    low_stock_threshold NUMERIC(12, 3) DEFAULT 5.000 NOT NULL,
    cost_per_unit_paise INT,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_inventory_items_tenant_active ON inventory_items(restaurant_id, is_active);
```

### 3.22 `recipe_ingredients` (`M8-T04`)

Junction mapping required ingredient quantities (`NUMERIC(12, 3)`) per serving of a menu item.

```sql
CREATE TABLE recipe_ingredients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    quantity_required NUMERIC(12, 3) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    CONSTRAINT uq_recipe_ingredient_item UNIQUE (menu_item_id, inventory_item_id)
);

CREATE INDEX idx_recipe_ingredients_tenant ON recipe_ingredients(restaurant_id, menu_item_id);
CREATE INDEX idx_recipe_ingredients_inventory ON recipe_ingredients(restaurant_id, inventory_item_id);
```

### 3.23 `table_sessions` (`M8-T05`)

Tracks active and historical dining sessions per table (`open -> billing -> closed`), enforcing at most one live session per table via a partial unique index.

```sql
CREATE TABLE table_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    table_id UUID NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    status VARCHAR(20) DEFAULT 'open' NOT NULL, -- 'open' | 'billing' | 'closed'
    party_size INT,
    opened_by VARCHAR(20) DEFAULT 'staff' NOT NULL, -- 'qr' | 'staff'
    opened_by_user_id UUID REFERENCES restaurant_users(id) ON DELETE SET NULL,
    closed_by_user_id UUID REFERENCES restaurant_users(id) ON DELETE SET NULL,
    opened_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    billing_requested_at TIMESTAMP WITH TIME ZONE,
    closed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE UNIQUE INDEX uq_table_sessions_one_live_per_table
    ON table_sessions(restaurant_id, table_id)
    WHERE status IN ('open', 'billing');
CREATE INDEX idx_table_sessions_tenant_status ON table_sessions(restaurant_id, status);
```

### 3.24 `waiter_calls` (`M8-T05`)

Diner service requests (`assistance`, `water`, `cutlery`, `bill`, `other`) routed to restaurant floor staff with `pending -> acknowledged -> resolved` workflow tracking.

```sql
CREATE TABLE waiter_calls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    table_id UUID NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    table_session_id UUID REFERENCES table_sessions(id) ON DELETE SET NULL,
    reason VARCHAR(30) DEFAULT 'assistance' NOT NULL,
    note VARCHAR(250),
    status VARCHAR(20) DEFAULT 'pending' NOT NULL, -- 'pending' | 'acknowledged' | 'resolved'
    acknowledged_by_user_id UUID REFERENCES restaurant_users(id) ON DELETE SET NULL,
    acknowledged_at TIMESTAMP WITH TIME ZONE,
    resolved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_waiter_calls_tenant_status_time ON waiter_calls(restaurant_id, status, created_at);
CREATE INDEX idx_waiter_calls_table_status ON waiter_calls(restaurant_id, table_id, status);
```

### 3.25 `orders` (`M9-T01`)

Stores tenant-isolated customer QR and waitstaff POS orders with integer-paise monetary totals, CGST/SGST splits, and SHA-256 request-hashed idempotency keys.

```sql
CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    table_id UUID REFERENCES tables(id) ON DELETE SET NULL,
    table_session_id UUID REFERENCES table_sessions(id) ON DELETE SET NULL,
    order_number VARCHAR(32) NOT NULL,
    token_number VARCHAR(24), -- e.g. TK-01 for takeaway counter pickup queues
    idempotency_key VARCHAR(128) NOT NULL,
    request_hash VARCHAR(64) NOT NULL,
    order_type VARCHAR(20) DEFAULT 'dine_in' NOT NULL, -- 'dine_in' | 'takeaway'
    placed_by VARCHAR(20) DEFAULT 'diner' NOT NULL, -- 'diner' | 'waiter' | 'admin'
    placed_by_user_id UUID REFERENCES restaurant_users(id) ON DELETE SET NULL,
    guest_name VARCHAR(100),
    guest_notes VARCHAR(500),
    status VARCHAR(20) DEFAULT 'pending' NOT NULL, -- 'pending' | 'confirmed' | 'preparing' | 'ready' | 'served' | 'cancelled'
    payment_mode VARCHAR(20) DEFAULT 'counter' NOT NULL, -- 'online' | 'counter'
    payment_status VARCHAR(20) DEFAULT 'unpaid' NOT NULL, -- 'unpaid' | 'pending_online' | 'paid' | 'failed' | 'refunded'
    subtotal_paise INT NOT NULL,
    gst_rate_bps INT NOT NULL,
    cgst_paise INT NOT NULL,
    sgst_paise INT NOT NULL,
    tax_paise INT NOT NULL,
    discount_paise INT DEFAULT 0 NOT NULL,
    total_paise INT NOT NULL,
    loyalty_diner_id UUID REFERENCES diner_loyalty_profiles(id) ON DELETE SET NULL,
    loyalty_reward_id UUID REFERENCES loyalty_rewards(id) ON DELETE SET NULL,
    loyalty_points_redeemed INT DEFAULT 0 NOT NULL,
    loyalty_points_earned INT DEFAULT 0 NOT NULL,
    takeaway_collected_at TIMESTAMP WITH TIME ZONE,
    confirmed_at TIMESTAMP WITH TIME ZONE,
    preparing_at TIMESTAMP WITH TIME ZONE,
    ready_at TIMESTAMP WITH TIME ZONE,
    served_at TIMESTAMP WITH TIME ZONE,
    cancelled_at TIMESTAMP WITH TIME ZONE,
    cancel_reason VARCHAR(250),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    CONSTRAINT uq_orders_tenant_idempotency UNIQUE (restaurant_id, idempotency_key),
    CONSTRAINT uq_orders_tenant_order_number UNIQUE (restaurant_id, order_number)
);

CREATE INDEX idx_orders_tenant_status_created ON orders(restaurant_id, status, created_at);
CREATE INDEX idx_orders_tenant_session ON orders(restaurant_id, table_session_id);
CREATE INDEX idx_orders_tenant_table ON orders(restaurant_id, table_id);
```

### 3.26 `order_items` (`M9-T01`)

Persists authoritative price, modifier, and deducted-stock snapshots for each line item in an order, alongside per-dish KDS preparation tracking.

```sql
CREATE TABLE order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id UUID REFERENCES menu_items(id) ON DELETE SET NULL,
    item_name VARCHAR(120) NOT NULL,
    dietary_type VARCHAR(20) NOT NULL,
    quantity INT NOT NULL,
    unit_base_price_paise INT NOT NULL,
    modifiers_total_paise INT NOT NULL,
    line_total_paise INT NOT NULL,
    selected_modifiers JSONB DEFAULT '[]'::jsonb NOT NULL,
    deducted_ingredients JSONB DEFAULT '[]'::jsonb NOT NULL,
    track_stock_deducted BOOLEAN DEFAULT FALSE NOT NULL,
    special_instructions VARCHAR(300),
    kitchen_status VARCHAR(20) DEFAULT 'pending' NOT NULL,
    inventory_deducted BOOLEAN DEFAULT FALSE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_order_items_tenant_order ON order_items(restaurant_id, order_id);
CREATE INDEX idx_order_items_tenant_kitchen_status ON order_items(restaurant_id, kitchen_status);
```

### 3.27 `order_payments` (`M9-T01`, extended `M12-T02`)

Tracks food order settlements separately from zero-commission P2P waitstaff UPI tip intents, including multi-payment equal and item-wise split tenders (`0016_cool_rafael_vega.sql`).

```sql
CREATE TABLE order_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    provider VARCHAR(30) DEFAULT 'counter_cash' NOT NULL, -- 'counter_cash' | 'counter_upi' | 'counter_card' | 'razorpay'
    status VARCHAR(30) DEFAULT 'pending' NOT NULL, -- 'pending' | 'authorized' | 'captured' | 'failed' | 'refunded'
    amount_paise INT NOT NULL,
    currency VARCHAR(10) DEFAULT 'INR' NOT NULL,
    split_label VARCHAR(80),
    split_items JSONB,
    gateway_order_id VARCHAR(128),
    gateway_payment_id VARCHAR(128),
    gateway_signature VARCHAR(256),
    gateway_event_id VARCHAR(128),
    collected_by_user_id UUID REFERENCES restaurant_users(id) ON DELETE SET NULL,
    notes VARCHAR(250),
    paid_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_order_payments_tenant_order ON order_payments(restaurant_id, order_id);
CREATE INDEX idx_order_payments_gateway_order ON order_payments(gateway_order_id);
```

### 3.28 `payment_webhook_events` (`M9-T02`)

Tracks processed Razorpay server-to-server webhook event IDs (`x-razorpay-event-id`) with RLS and `UNIQUE(event_id)` deduplication.

```sql
CREATE TABLE payment_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id VARCHAR(128) NOT NULL UNIQUE,
    provider VARCHAR(30) DEFAULT 'razorpay' NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    restaurant_id UUID REFERENCES restaurants(id) ON DELETE CASCADE,
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
    gateway_order_id VARCHAR(128),
    gateway_payment_id VARCHAR(128),
    payload_hash VARCHAR(64) NOT NULL,
    processed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_payment_webhook_events_gateway_order ON payment_webhook_events(gateway_order_id);
```

### 3.29 `loyalty_programs`, `loyalty_rewards`, `diner_loyalty_profiles`, `diner_otp_challenges`, `diner_favorites`, & `loyalty_transactions` (`M12-T01`)

Opt-in DPDP Act 2023-compliant diner loyalty, favorites, and repeat-diner perk tables strictly isolated per restaurant with PostgreSQL `FORCE ROW LEVEL SECURITY` (`0015_fat_overlord.sql`), accompanied by loyalty attribution columns on `orders` (`loyalty_diner_id`, `loyalty_reward_id`, `loyalty_points_redeemed`, `loyalty_points_earned`):

- **`loyalty_programs`**: Per-tenant rules (`is_enabled`, `points_per_100_inr`, `welcome_bonus_points`, `point_expiry_days`, `consent_notice_version`, `updated_by_user_id`).
- **`loyalty_rewards`**: Admin-configured perks (`fixed_discount`, `percent_discount` + `max_discount_paise`, `free_item` linked to `menu_items`, `points_cost`, `min_order_paise`, `is_active`).
- **`diner_loyalty_profiles`**: Strictly venue-scoped verified diner balances (`UNIQUE(restaurant_id, phone_hash)`) encrypting phone numbers at rest via AES-256-GCM (`phone_ciphertext`, `phone_iv`, `phone_tag`) paired with tenant-scoped HMAC-SHA256 `phone_hash`, `phone_masked`, explicit DPDP consent metadata (`dpdp_consent_version`, `dpdp_consent_recorded_at`, `dpdp_consent_ip_hash`), `points_balance`, `lifetime_points_earned`, `lifetime_points_redeemed`, and `visit_count`. Deleting the profile permanently cascades favorites, transactions, and challenges while preserving anonymous order totals (`orders.loyalty_diner_id ON DELETE SET NULL`).
- **`diner_otp_challenges`**: Short-lived 6-digit CSPRNG challenges storing HMAC-hashed OTPs (`otp_hash`), `attempts`, `max_attempts`, `expires_at`, and DPDP consent timestamp.
- **`diner_favorites`**: `UNIQUE(restaurant_id, diner_profile_id, menu_item_id)` storing synced guest dish favorites.
- **`loyalty_transactions`**: Immutable point ledger (`earn_order`, `redeem_reward`, `welcome_bonus`, `refund_clawback`, `redemption_refund`, `admin_adjust`) enforcing `UNIQUE(order_id, entry_type) WHERE order_id IS NOT NULL` for atomic idempotency.

### 3.30 `restaurant_groups` & `restaurant_group_memberships` (`M12-T03`)

Multi-branch hospitality group directory (`0017_majestic_gorgon.sql`), preserving strict single-tenant RLS isolation per outlet while linking sibling restaurants for authorized `owner`, `admin`, and `manager` branch switching:

- **`restaurants.group_id`**: Nullable UUID foreign key (`REFERENCES restaurant_groups(id) ON DELETE SET NULL`, indexed via `idx_restaurants_group`) associating an outlet with a hospitality group without relaxing tenant scoping.
- **`restaurant_groups`**: Non-tenant parent group registry storing `id` (UUID PK), `name` (`VARCHAR(120)`), `slug` (`VARCHAR(100) UNIQUE`), `created_at`, and `updated_at` (`idx_restaurant_groups_slug`).
- **`restaurant_group_memberships`**: Strictly tenant-scoped cross-outlet authorization matrix storing `id` (UUID PK), `group_id` (`REFERENCES restaurant_groups(id) ON DELETE CASCADE`), `restaurant_id` (`REFERENCES restaurants(id) ON DELETE CASCADE`), `user_id` (`REFERENCES restaurant_users(id) ON DELETE CASCADE`), `role` (`'owner' | 'admin' | 'manager'`), and `is_active`, with `UNIQUE(restaurant_id, user_id)` (`uq_branch_membership_tenant_user`) and indexes (`idx_branch_membership_user`, `idx_branch_membership_group_rest`), governed by PostgreSQL `ENABLE` and `FORCE ROW LEVEL SECURITY` (`tenant_isolation_policy`).
