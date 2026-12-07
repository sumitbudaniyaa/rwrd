# glup Environment Variable Dictionary

This document specifies all environment variables utilized across the backend API and client applications. **Never commit actual secrets or production values.** All variables are validated at application boot using Zod; any missing required variable causes an immediate fail-fast termination.

---

## 1. Backend API (`apps/api`)

| Variable                      | Required | Type          | Purpose                                                                                                           | Example Value (Dummy)                                                                                                                 |
| :---------------------------- | :------: | :------------ | :---------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`                    |   Yes    | Enum          | Runtime environment (`development`, `test`, `production`)                                                         | `development`                                                                                                                         |
| `PORT`                        |   Yes    | Number        | Port on which the Express server listens                                                                          | `4000`                                                                                                                                |
| `API_BASE_URL`                |   Yes    | String (URL)  | Fully qualified public URL of the backend API                                                                     | `http://localhost:4000`                                                                                                               |
| `DATABASE_URL`                |   Yes    | String (URL)  | PostgreSQL connection string                                                                                      | `postgresql://postgres:postgres@localhost:5432/tiptable_dev`                                                                          |
| `REDIS_URL`                   |   Yes    | String (URL)  | Redis connection string for rate limiting & BullMQ                                                                | `redis://localhost:6379`                                                                                                              |
| `CORS_ALLOWED_ORIGINS`        |   Yes    | CSV URLs      | Comma-delimited list of allowed client origins                                                                    | `http://localhost:3000,http://localhost:3001,http://localhost:3002,http://localhost:3003,http://localhost:3004,http://localhost:3005` |
| `TRUST_PROXY`                 |   Yes    | Boolean/Num   | Express trust proxy setting for reverse proxies                                                                   | `1`                                                                                                                                   |
| `LOG_LEVEL`                   |   Yes    | Enum          | Pino log level (`trace`, `debug`, `info`, `warn`, `error`)                                                        | `info`                                                                                                                                |
| `APP_TIMEZONE`                |    No    | String (IANA) | Default operational IANA timezone for midnight analytics                                                          | `Asia/Kolkata`                                                                                                                        |
| `ADMIN_JWT_SECRET`            |   Yes    | String        | 256-bit signing secret for Restaurant Admin access tokens                                                         | `secret_admin_jwt_dummy_key_minimum_32_chars!`                                                                                        |
| `ADMIN_JWT_EXPIRES_IN`        |   Yes    | String        | TTL for Restaurant Admin access tokens                                                                            | `15m`                                                                                                                                 |
| `ADMIN_REFRESH_SECRET`        |   Yes    | String        | 256-bit signing secret for Restaurant Admin refresh tokens                                                        | `secret_admin_refresh_dummy_key_minimum_32_chars!`                                                                                    |
| `ADMIN_REFRESH_EXPIRES_IN`    |   Yes    | String        | TTL for Restaurant Admin refresh tokens                                                                           | `7d`                                                                                                                                  |
| `PORTAL_JWT_SECRET`           |   Yes    | String        | 256-bit signing secret for Company Portal access tokens                                                           | `secret_portal_jwt_dummy_key_minimum_32_chars!`                                                                                       |
| `PORTAL_JWT_EXPIRES_IN`       |   Yes    | String        | TTL for Company Portal access tokens                                                                              | `15m`                                                                                                                                 |
| `PORTAL_REFRESH_SECRET`       |   Yes    | String        | 256-bit signing secret for Company Portal refresh tokens                                                          | `secret_portal_refresh_dummy_key_minimum_32_chars!`                                                                                   |
| `PORTAL_REFRESH_EXPIRES_IN`   |   Yes    | String        | TTL for Company Portal refresh tokens                                                                             | `24h`                                                                                                                                 |
| `DINER_JWT_SECRET`            |    No    | String        | Signing secret for opt-in diner loyalty JWT sessions (falls back to domain-HMAC of `ADMIN_JWT_SECRET` if omitted) | `secret_diner_loyalty_dummy_key_min_32_chars!`                                                                                        |
| `DINER_JWT_EXPIRES_IN`        |    No    | String        | TTL for verified diner loyalty JWT sessions                                                                       | `30d`                                                                                                                                 |
| `VPA_ENCRYPTION_KEY`          |   Yes    | Hex (64 char) | 32-byte hexadecimal AES-256-GCM master encryption key                                                             | `0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef`                                                                    |
| `VPA_ENCRYPTION_KEY_PREV`     |    No    | Hex (64 char) | Secondary key used during master key rotation                                                                     | `fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210`                                                                    |
| `S3_ENDPOINT`                 |   Yes    | String (URL)  | S3-compatible object storage endpoint (MinIO / S3 / R2)                                                           | `http://localhost:9000`                                                                                                               |
| `S3_BUCKET`                   |   Yes    | String        | Storage bucket name for photos & assets                                                                           | `tiptable-media`                                                                                                                      |
| `S3_REGION`                   |   Yes    | String        | AWS region or MinIO region                                                                                        | `us-east-1`                                                                                                                           |
| `S3_ACCESS_KEY`               |   Yes    | String        | Storage service access key                                                                                        | `minioadmin`                                                                                                                          |
| `S3_SECRET_KEY`               |   Yes    | String        | Storage service secret key                                                                                        | `minioadmin`                                                                                                                          |
| `S3_FORCE_PATH_STYLE`         |   Yes    | Boolean       | Set true for MinIO local storage                                                                                  | `true`                                                                                                                                |
| `S3_PUBLIC_BASE_URL`          |    No    | String (URL)  | Optional public CDN/S3 base URL for uploaded media assets                                                         | `https://media.glup.in`                                                                                                               |
| `PORTAL_ALLOWED_IPS`          |    No    | CSV CIDRs     | Optional IP allowlist for internal portal API routes                                                              | `192.168.1.0/24,10.0.0.0/8`                                                                                                           |
| `TURNSTILE_SECRET_KEY`        |    No    | String        | Cloudflare Turnstile secret key for demo lead capture                                                             | `0x4AAAAAAABBBBBB_dummy_secret_key`                                                                                                   |
| `SENTRY_DSN`                  |    No    | String (URL)  | Sentry telemetry DSN for error reporting                                                                          | `https://dummy@sentry.io/123456`                                                                                                      |
| `GOOGLE_PLACES_API_KEY`       |    No    | String        | Google Cloud API Key for Places Search & Review Link Gen                                                          | `AIzaSyDummyKey_GooglePlacesApiKey32Chars`                                                                                            |
| `RAZORPAY_KEY_ID`             |    No    | String        | Razorpay Key ID for food order Checkout (never tips)                                                              | `rzp_test_dummy_key_id_123456`                                                                                                        |
| `RAZORPAY_KEY_SECRET`         |    No    | String        | Razorpay Key Secret for Orders API & Checkout HMAC                                                                | `dummy_razorpay_key_secret_32chars`                                                                                                   |
| `RAZORPAY_WEBHOOK_SECRET`     |    No    | String        | Razorpay webhook secret for `x-razorpay-signature` HMAC                                                           | `dummy_razorpay_webhook_secret_32ch`                                                                                                  |
| `RAZORPAY_API_BASE_URL`       |    No    | String (URL)  | Base URL for Razorpay Orders REST API                                                                             | `https://api.razorpay.com/v1`                                                                                                         |
| `RATE_LIMIT_GLOBAL_MAX`       |   Yes    | Number        | Max requests per IP per window across all endpoints                                                               | `1000`                                                                                                                                |
| `RATE_LIMIT_GLOBAL_WINDOW_MS` |   Yes    | Number        | Sliding window duration in milliseconds                                                                           | `60000`                                                                                                                               |
| `RATE_LIMIT_AUTH_MAX`         |   Yes    | Number        | Max authentication attempts per IP per window                                                                     | `100`                                                                                                                                 |
| `RATE_LIMIT_AUTH_WINDOW_MS`   |   Yes    | Number        | Sliding window duration for authentication endpoints                                                              | `900000`                                                                                                                              |
| `RATE_LIMIT_INTENT_MAX`       |   Yes    | Number        | Max tip intent creations per IP per window                                                                        | `10`                                                                                                                                  |
| `RATE_LIMIT_INTENT_WINDOW_MS` |   Yes    | Number        | Sliding window duration for tip intent endpoints                                                                  | `60000`                                                                                                                               |
| `ORDER_DEFAULT_GST_BPS`       |    No    | Number        | Default tax-exclusive GST rate in basis points (500 = 5%)                                                         | `500`                                                                                                                                 |
| `KDS_WARN_MINUTES`            |    No    | Number        | Kitchen SLA prep turnaround warning threshold (minutes)                                                           | `12`                                                                                                                                  |
| `KDS_CRITICAL_MINUTES`        |    No    | Number        | Kitchen SLA critical prep turnaround breach threshold (m)                                                         | `20`                                                                                                                                  |
| `RATE_LIMIT_ORDER_MAX`        |    No    | Number        | Max public order placement attempts per IP per window                                                             | `30`                                                                                                                                  |
| `RATE_LIMIT_ORDER_WINDOW_MS`  |    No    | Number        | Sliding window duration for public order endpoints                                                                | `60000`                                                                                                                               |
| `RATE_LIMIT_OTP_MAX`          |    No    | Number        | Max diner loyalty OTP challenges per IP per window                                                                | `5`                                                                                                                                   |
| `RATE_LIMIT_OTP_WINDOW_MS`    |    No    | Number        | Sliding window duration for loyalty OTP challenges (ms)                                                           | `600000`                                                                                                                              |
| `LOYALTY_OTP_TTL_SECONDS`     |    No    | Number        | Expiration TTL for 6-digit diner verification OTPs (s)                                                            | `300`                                                                                                                                 |
| `LOYALTY_OTP_MAX_ATTEMPTS`    |    No    | Number        | Max failed attempts before a diner OTP challenge locks                                                            | `5`                                                                                                                                   |
| `SMS_PROVIDER`                |    No    | Enum          | OTP delivery driver (`dev_console`, `webhook`, `disabled`)                                                        | `dev_console`                                                                                                                         |
| `SMS_WEBHOOK_URL`             |    No    | String (URL)  | HTTPS webhook endpoint when `SMS_PROVIDER=webhook`                                                                | `https://sms.example.com/v1/send-otp`                                                                                                 |
| `SMS_WEBHOOK_AUTH_TOKEN`      |    No    | String        | Optional bearer secret sent with SMS webhook deliveries                                                           | `dummy_sms_webhook_bearer_token`                                                                                                      |
| `SOCKET_IO_PATH`              |    No    | String        | HTTP path prefix mounted for the Socket.IO server                                                                 | `/socket.io`                                                                                                                          |
| `SOCKET_IO_REDIS_ENABLED`     |    No    | Boolean       | Enables `@socket.io/redis-adapter` pub/sub fan-out                                                                | `true`                                                                                                                                |
| `SOCKET_IO_PING_INTERVAL_MS`  |    No    | Number        | Socket.IO server heartbeat interval in milliseconds                                                               | `25000`                                                                                                                               |
| `SOCKET_IO_PING_TIMEOUT_MS`   |    No    | Number        | Socket.IO heartbeat disconnect timeout in milliseconds                                                            | `20000`                                                                                                                               |

---

## 2. Customer Mobile App (`apps/customer`)

All frontend variables must be prefixed with `VITE_` and contain **zero sensitive secrets**.

| Variable                            | Required | Type         | Purpose                                                          | Example Value                                  |
| :---------------------------------- | :------: | :----------- | :--------------------------------------------------------------- | :--------------------------------------------- |
| `VITE_API_BASE_URL`                 |   Yes    | String (URL) | Base URL for the glup REST API                                   | `http://localhost:4000`                        |
| `VITE_APP_ENV`                      |   Yes    | Enum         | Application environment (`development`, `staging`, `production`) | `development`                                  |
| `VITE_RAZORPAY_CHECKOUT_SCRIPT_URL` |    No    | String (URL) | External Razorpay Checkout JS SDK URL for online food orders     | `https://checkout.razorpay.com/v1/checkout.js` |
| `VITE_SENTRY_DSN`                   |    No    | String (URL) | Sentry DSN for frontend error telemetry                          | `https://dummy@sentry.io/123456`               |

---

## 3. Restaurant Admin App (`apps/admin`)

| Variable                    | Required | Type         | Purpose                                                 | Example Value                    |
| :-------------------------- | :------: | :----------- | :------------------------------------------------------ | :------------------------------- |
| `VITE_API_BASE_URL`         |   Yes    | String (URL) | Base URL for the glup REST API                          | `http://localhost:4000`          |
| `VITE_PORTAL_APP_URL`       |   Yes    | String (URL) | Allowed Company Portal origin for `postMessage`         | `http://localhost:3002`          |
| `VITE_WAITER_APP_URL`       |    No    | String (URL) | Target URL for Waiter Portal quick-launch links         | `http://localhost:3004`          |
| `VITE_KITCHEN_APP_URL`      |    No    | String (URL) | Target URL for Kitchen KDS quick-launch links           | `http://localhost:3005`          |
| `VITE_SOCKET_IO_PATH`       |    No    | String       | Socket.IO handshake path for live Admin order sync      | `/socket.io`                     |
| `VITE_KDS_WARN_MINUTES`     |    No    | Integer      | Elapsed ticket warning SLA threshold in minutes         | `12`                             |
| `VITE_KDS_CRITICAL_MINUTES` |    No    | Integer      | Elapsed ticket critical SLA breach threshold in minutes | `20`                             |
| `VITE_APP_ENV`              |   Yes    | Enum         | Application environment                                 | `development`                    |
| `VITE_SENTRY_DSN`           |    No    | String (URL) | Sentry DSN                                              | `https://dummy@sentry.io/123456` |

---

## 4. Company Portal (`apps/portal`)

| Variable             | Required | Type         | Purpose                                            | Example Value                    |
| :------------------- | :------: | :----------- | :------------------------------------------------- | :------------------------------- |
| `VITE_API_BASE_URL`  |   Yes    | String (URL) | Base URL for the glup REST API                     | `http://localhost:4000`          |
| `VITE_ADMIN_APP_URL` |    No    | String (URL) | Target location of Restaurant Admin for delegation | `http://localhost:5174`          |
| `VITE_APP_ENV`       |   Yes    | Enum         | Application environment                            | `development`                    |
| `VITE_SENTRY_DSN`    |    No    | String (URL) | Sentry DSN                                         | `https://dummy@sentry.io/123456` |

---

## 5. Public Landing Site (`apps/landing`)

| Variable                  | Required | Type         | Purpose                                | Example Value                     |
| :------------------------ | :------: | :----------- | :------------------------------------- | :-------------------------------- |
| `VITE_API_BASE_URL`       |   Yes    | String (URL) | Base URL for the glup REST API         | `http://localhost:4000`           |
| `VITE_CUSTOMER_APP_URL`   |   Yes    | String (URL) | Public customer experience URL         | `http://localhost:3000`           |
| `VITE_ADMIN_APP_URL`      |   Yes    | String (URL) | Restaurant admin login portal redirect | `http://localhost:3001`           |
| `VITE_PORTAL_APP_URL`     |   Yes    | String (URL) | Company platform staff portal redirect | `http://localhost:3002`           |
| `VITE_TURNSTILE_SITE_KEY` |    No    | String       | Cloudflare Turnstile public widget key | `0x4AAAAAAABBBBBB_dummy_site_key` |
| `VITE_APP_ENV`            |   Yes    | Enum         | Application environment                | `development`                     |

---

## 6. Waiter Floor & POS Portal (`apps/waiter`)

| Variable              | Required | Type         | Purpose                                           | Example Value           |
| :-------------------- | :------: | :----------- | :------------------------------------------------ | :---------------------- |
| `VITE_API_BASE_URL`   |   Yes    | String (URL) | Base URL for the glup REST API & Socket.IO server | `http://localhost:4000` |
| `VITE_SOCKET_IO_PATH` |    No    | String       | Socket.IO handshake path                          | `/socket.io`            |
| `VITE_ADMIN_APP_URL`  |    No    | String (URL) | Link target for Restaurant Admin billing upgrade  | `http://localhost:3001` |
| `VITE_APP_ENV`        |   Yes    | Enum         | Application environment                           | `development`           |

---

## 7. Kitchen Display System Portal (`apps/kitchen`)

| Variable                    | Required | Type / Values                          | Dummy Example           | Description                                                                   |
| :-------------------------- | :------- | :------------------------------------- | :---------------------- | :---------------------------------------------------------------------------- |
| `KITCHEN_APP_URL`           | No       | URL string                             | `http://localhost:3005` | Kitchen KDS portal base URL referenced by `.env.example` / deployment setups. |
| `VITE_API_BASE_URL`         | Yes      | URL string                             | `http://localhost:4000` | Base URL of the Core API (`/api/v1` suffix is normalized at runtime).         |
| `VITE_SOCKET_IO_PATH`       | No       | URL path string                        | `/socket.io`            | Socket.IO engine handshake path matching `apps/api`.                          |
| `VITE_ADMIN_APP_URL`        | No       | URL string                             | `http://localhost:3001` | Admin portal URL linked for full restaurant operations & subscription setup.  |
| `VITE_KDS_WARN_MINUTES`     | No       | Positive integer string (minutes)      | `12`                    | Ticket elapsed prep time threshold (amber SLA warning highlight).             |
| `VITE_KDS_CRITICAL_MINUTES` | No       | Positive integer string (minutes)      | `20`                    | Ticket elapsed prep time threshold (red SLA critical/overdue highlight).      |
| `VITE_APP_ENV`              | No       | `development \| staging \| production` | `development`           | Frontend deployment environment label.                                        |
