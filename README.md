# Period Tracker Backend (Supabase PostgreSQL + Fastify TypeScript)

High-performance, privacy-first menstruation tracker backend built on **event-sourced daily logging**, an **adaptive exponentially-weighted statistical prediction engine**, **strict PostgreSQL Row-Level Security (RLS)**, and **AES-256-GCM field-level encryption**.

## Architecture Highlights

- **Event-Sourced Single Source of Truth**: `daily_logs` stores timezone-naive `DATE` (`YYYY-MM-DD`) entries; `cycles` and `predictions` are deterministically re-derived inside atomic PostgreSQL transactions.
- **High-Performance Fastify v5 + PostgreSQL RPCs**:
  - `POST /v1/logs` and `DELETE /v1/logs/:date` complete in **2 DB round-trips** (atomic `upsert_daily_log_and_snapshot` → sub-millisecond pure TS Cycle Engine → atomic `commit_cycle_engine_state` with per-user `pg_advisory_xact_lock`).
  - Partial indexes on menstrual flow days, biomarkers (`bbt_c` / `lh_result`), active predictions, and GIN index on `symptoms`.
  - Parallel read fan-out on `GET /v1/dashboard` and `GET /v1/export`.
- **Privacy & Security**:
  - Per-request Supabase client bound to caller's JWT (RLS strictly enforced via `FORCE ROW LEVEL SECURITY` and `SECURITY INVOKER` RPCs).
  - `service_role` strictly isolated to the scheduled notification worker and cascading hard-delete endpoint (`DELETE /v1/account`).
  - `daily_logs.notes_encrypted` uses **AES-256-GCM** with 96-bit random IVs, versioned key rotation, and AAD bound to `user_id:log_date`.
  - Structured Pino logs automatically redact authorization tokens and health fields.
  - Discreet lock-screen push notification copy (e.g., `"Upcoming event in 2 days."`).

## Quick Start

### 1. Install Dependencies & Configure Environment

```bash
npm install
cp .env.example .env
# Generate a 32-byte AES-256-GCM encryption key:
npm run generate:key
```

Populate `.env` with your Supabase project credentials (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) and the generated `NOTES_ENCRYPTION_KEY`.

### 2. Apply Supabase SQL Migrations

**Option A — Supabase Cloud / Supabase CLI:**
```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```
Or paste `supabase/migrations/20260101000000_init_period_tracker.sql` directly into the Supabase Dashboard SQL Editor.

**Option B — Local Supabase Stack (Docker):**
```bash
npx supabase start
```

### 3. Run API & Notification Worker

```bash
# Development (hot reload)
npm run dev

# Production build & start
npm run build
npm start

# Scheduled notification worker (continuous or one-shot for cron)
npm run worker
npm run worker:once
```

### 3B. Run Mobile App (React Native / Expo — iOS, Android & Web)

The bilingual (Myanmar + English) mobile app lives in [`mobile/`](./mobile/) and is pre-configured to connect to the live Supabase Cloud project and Fastify API:

```bash
# Terminal 1: Start Fastify API
npm run dev

# Terminal 2: Start Expo Mobile App
npm run mobile:start     # Scan QR with Expo Go on iOS/Android
npm run mobile:android   # Android Emulator
npm run mobile:ios       # iOS Simulator
npm run mobile:web       # Browser preview
```

> **Physical phone note:** Expo Go automatically detects your laptop's Wi-Fi LAN IP when started via `npm run mobile:start` or `npm run mobile:clear`.

### 3C. Build Direct-Install Android APK (No Play Store Required)

1. **Deploy the Backend API to HTTPS** (so the APK works on 4G/5G anywhere, not just home Wi-Fi):
   - Push this repo to GitHub and connect it to [Render](https://render.com) (auto-reads [`render.yaml`](./render.yaml) & [`Dockerfile`](./Dockerfile) in Singapore region next to Supabase `ap-southeast-1`).
   - Add `NOTES_ENCRYPTION_KEY` (from your `.env`) and `SUPABASE_SERVICE_ROLE_KEY` in Render Environment Variables.
   - Add `https://<your-render-url>/auth/confirmed` under Supabase Dashboard → Authentication → URL Configuration → Redirect URLs so new email sign-ups confirm directly on mobile.
2. **Point `mobile/eas.json` to your live HTTPS URL**:
   - Update `preview.env.EXPO_PUBLIC_API_URL` in [`mobile/eas.json`](./mobile/eas.json) with your Render URL (e.g., `https://period-tracker-api.onrender.com`).
3. **Build the downloadable `.apk` via EAS Cloud**:
   ```bash
   npm install -g eas-cli
   eas login
   npm run mobile:apk
   ```
   Scan the generated QR code on your Android phone to download and install `Win` directly.

### 4. Tests & Live PostgreSQL RLS Verification

```bash
npm run typecheck
npm test

# Verify SQL migration, RLS isolation, RPCs, worker idempotency, and hard-delete cascades against real PostgreSQL:
docker compose up -d
npm run test:db
docker compose down -v
```

## API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Health check |
| `POST` | `/v1/logs` | Upsert daily log, encrypt notes, stitch cycles & update predictions, return updated dashboard |
| `GET` | `/v1/logs?from=&to=` | List decrypted daily logs in calendar range |
| `DELETE` | `/v1/logs/:date` | Remove daily log and synchronously recompute cycles & predictions |
| `GET` | `/v1/dashboard?date=YYYY-MM-DD` | Home-screen cycle day, phase, countdown, late status, predictions, and medical disclaimer |
| `GET` | `/v1/cycles` | Derived cycle history |
| `PATCH` | `/v1/cycles/:id` | Toggle `is_excluded` on an anomalous cycle and recompute forecasts |
| `GET` | `/v1/insights?lookback_cycles=12` | SQL-aggregated symptom & mood correlations by cycle day and phase |
| `GET` / `PATCH` | `/v1/profile` | Manage timezone, life-stage mode (`tracking`, `trying_to_conceive`, `pregnant`, `postpartum`, `perimenopause`), and baselines |
| `GET` / `POST` / `DELETE` | `/v1/push-tokens` | Register/manage FCM/APNs/Web tokens & discreet reminder lead times |
| `GET` | `/v1/export?format=json\|csv` | One-click decrypted data export |
| `DELETE` | `/v1/account` | Permanent cascading hard-delete (`{ "confirm": "DELETE_MY_ACCOUNT" }`) |
