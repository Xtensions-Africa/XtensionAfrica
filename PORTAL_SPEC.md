# Xtensions Africa Client Portal: Build Spec

> Build spec for Claude Code. Source: *Xtensions Africa Business Summary* (Nov 2026).
> Read the whole file before writing code. Build in the phase order in section 9.

## 1. Context

Xtensions Africa is a Pan-African communications company (PR, media distribution, live events, podcasts, documentaries). Its first product is **Studio 105.7**, a podcast and video-podcast studio inside Radio Univers 105.7 FM at the University of Ghana, Legon.

The client portal lives on **xtensions.live**. In version 1 it lets studio clients and sponsors book sessions, pay, receive their episodes and approve them. Staff run everything from a back office.

Key business facts the code has to respect:

- Creators pay **per episode**. Students at the University of Ghana pay from **GH₵ 350**; other clients pay standard rates.
- Gross booking revenue is split **30% to Radio Univers, 70% to Xtensions**, reported and paid monthly by the 15th.
- **Organisations pay a deposit before any work.**
- **A named person approves everything published.**
- **Personal data is used only with consent.** The company registers with Ghana's Data Protection Commission.
- Payments: **mobile money and card**.
- Deadlines: bookings and payments live by **day 45**; studio open to the public by **day 75**; Creator Passes pre-sold by **day 60**.

## 2. Stack

Decided (Dec 2026):

- **Framework:** Next.js 15 (App Router), plain JavaScript, in the existing repo. Hosting on Vercel.
- **Database:** PostgreSQL (hosted, e.g. Neon/Supabase), SQL migrations in `db/migrations`, `pg` driver, no ORM.
- **Payments:** Paystack (confirmed).
- **File storage:** private Vercel Blob with signed, expiring URLs (Phase 1: run sheets, student IDs).
- **Email:** provider TBC (Resend assumed); SMS stubbed in Phase 1.

Assumed unless changed above:

- Relational database (PostgreSQL), so the constraints in section 6 can be enforced in the DB.
- Payment provider: **Paystack** (mobile money and card, GH₵). Confirm.
- File storage: S3-compatible object storage with signed, expiring download URLs.
- All times stored in UTC and shown in **Africa/Accra**.
- Money stored as **integers in pesewas** (GH₵ 1 = 100 pesewas), never floats. Column suffix `_p`.

## 3. Scope

**In v1:** creators (students, individuals, organisations), sponsors, the staff back office, an optional read-only partner view for Radio Univers.

**After day 100 (do not build yet):** PR retainer clients (campaigns, release approvals, coverage reports), Xtensions Wire, Xtensions Intelligence.

**One portal, many services (decided Dec 2026, replaces the earlier "Media Network is separate" rule).** There is one sign-up and one login for everyone: journalists, students, creators, organisations, sponsors. At sign-up the user chooses what they are; that sets the account type and the starting **services**. Services are modules in `account_services`:

- `studio`: bookings, Creator Pass, billing, episodes.
- `media_network`: the personal story feed, preferences, digest (the existing journalist features, migrated in).
- later: `sponsor`, `pr`.

Rules:

- A user can add or remove services from the portal, but **must always keep at least one active service**. Enforce in the service layer and in the DB.
- Each route needs the right role **and** the matching service switched on.
- The dashboard shows cards only for services the account has on.
- One user may belong to several accounts (e.g. a student who is also a journalist); show an account switcher only when there is more than one.
- **Journalist data stays private.** A journalist's profile, contact details and preferences are visible only to that user and to staff. No portal page or API returns a list of journalists or their contacts. Clients see coverage *results* only. Test this.
- Existing Media Network subscribers are migrated once from Blob into `users` with `media_network` on, keeping their password hashes. The old `ADMIN_PASSWORD` admin is replaced by staff roles.

## 4. Roles and permissions

Every client-side record carries `account_id`. **Every client query is scoped to the accounts the current user belongs to.** Enforce this in one place (middleware, policy layer or row-level security), not ad hoc per route.

| Role | Who | Can see and do | Must never see |
| --- | --- | --- | --- |
| `creator` | Student or individual; one person per account | Own bookings, episodes, files, invoices, Creator Pass, messages | Other accounts, internal notes, costs |
| `org_owner` | Lead of an organisation account | Everything on the account; manage team members; pay deposits | Other accounts |
| `org_member` | Member of an organisation account | Bookings and episodes on the account; billing only if `can_see_billing` | Billing (default), other accounts |
| `sponsor` | Sponsor contact | Package, deliverables, monthly sponsor reports, invoices | Creator data beyond public episodes |
| `partner` | Radio Univers (optional) | Monthly revenue-share report | Client names, contacts, per-client data |
| `admin` | CEO/MD | Everything | — |
| `accounts` | Accounts Manager | Clients, invoices, payments, sponsors, revenue share | — |
| `producer` | Studio crew | Schedule, bookings, episode pipeline, uploads, messages | Payment details |
| `assistant` | Radio Univers volunteer | Day schedule and check-in only | Prices, invoices, client contacts |

Client roles come from `account_members.role` plus `accounts.type`. Staff roles come from `users.staff_role`. A user with a `staff_role` uses the back office; a user without one uses the portal.

Messages have an `internal` boolean. **Internal messages are returned only to staff.** Test this explicitly.

## 5. Pages and routes

Phase numbers refer to section 9.

### Public (xtensions.live)

| Route | Page | Notes | Phase |
| --- | --- | --- | --- |
| `/studio/book` | Book Studio 105.7 | Rate card, free slots, **guest checkout**. Account is created after successful payment, with a magic-link email to set a password. | 1 |
| `/login` | Sign in | Email + password, or one-time code by email/SMS | 1 |

### Client portal (`/portal`)

| Route | Page | Roles | Shows | Phase |
| --- | --- | --- | --- | --- |
| `/portal` | Dashboard | all clients | Next session, episodes awaiting approval, amount due, latest messages | 1 |
| `/portal/bookings` | Bookings | creator, org | Upcoming and past sessions | 1 |
| `/portal/bookings/:id` | Booking detail | creator, org | Time, format, guests, prep checklist, run sheet upload, guest release links, reschedule/cancel | 1 |
| `/portal/bookings/new` | New booking | creator, org | Service, slot, guests; pay now, use a pass credit, or pay a deposit | 1 |
| `/portal/pass` | Creator Pass | creator, org | Credits left, expiry, buy more | 1 |
| `/portal/billing` | Invoices and payments | paying roles | Invoices, receipts, pay by mobile money or card | 1 |
| `/portal/billing/:id` | Invoice detail | paying roles | Lines, payments, pay button, PDF receipt | 1 |
| `/portal/profile` | Profile and consent | all clients | Contact details, notification channel, consents, student verification upload | 1 |
| `/portal/episodes` | Episodes | creator, org | Each episode with status and due date | 2 |
| `/portal/episodes/:id` | Episode detail | creator, org | Stream/download files, **Approve**, **Request revision** with notes | 2 |
| `/portal/messages` | Messages | all clients | Threads per booking, episode or invoice | 2 |
| `/portal/team` | Team | org_owner | Invite/remove members, set `can_see_billing` | 2 |
| `/portal/sponsor` | Sponsor overview | sponsor | Package, series, deliverables done vs promised | 2 |
| `/portal/sponsor/reports` | Sponsor reports | sponsor | Monthly reports: episodes aired, listens, views | 2 |
| `/portal/campaigns` | Campaigns and coverage | PR clients | Not in v1 | 3 |

### Back office (`/admin`)

| Route | Page | Roles | Shows | Phase |
| --- | --- | --- | --- | --- |
| `/admin/calendar` | Studio calendar | producer, assistant, admin | Day/week view, blackouts, check-in | 1 |
| `/admin/bookings` | Bookings management | producer, accounts, admin | Create, move, cancel; mark no-show | 1 |
| `/admin/clients` | Clients | accounts, admin | Accounts, members, history | 1 |
| `/admin/verification` | Student verification | accounts, admin | Approve/reject student IDs or university emails | 1 |
| `/admin/settings` | Rates and settings | admin | Services, prices, student price, slot length, opening hours | 1 |
| `/admin/invoices` | Invoices and collections | accounts, admin | Issued, overdue, outstanding deposits, send reminders | 1 |
| `/admin/episodes` | Episode pipeline | producer, admin | Board by status, due dates, uploads | 2 |
| `/admin/sponsors` | Sponsors | accounts, admin | Packages, deliverables, publish monthly reports | 2 |
| `/admin/revenue-share` | Revenue share | accounts, admin, partner (read-only) | Monthly gross, 30% partner share, mark paid | 2 |

## 6. Data model

```sql
-- Enums
CREATE TYPE account_type      AS ENUM ('individual','student','organisation','sponsor','partner');
CREATE TYPE member_role       AS ENUM ('owner','member');
CREATE TYPE staff_role        AS ENUM ('admin','accounts','producer','assistant');
CREATE TYPE service_format    AS ENUM ('audio','video','branded');
CREATE TYPE booking_status    AS ENUM ('pending_payment','confirmed','checked_in','completed','cancelled','no_show');
CREATE TYPE episode_status    AS ENUM ('recorded','editing','client_review','revision_requested','approved','delivered');
CREATE TYPE file_kind         AS ENUM ('raw_audio','edited_audio','video','clip','thumbnail','run_sheet','report','other');
CREATE TYPE invoice_kind      AS ENUM ('booking','deposit','pass','sponsorship','retainer');
CREATE TYPE invoice_status    AS ENUM ('draft','issued','part_paid','paid','overdue','void');
CREATE TYPE payment_channel   AS ENUM ('momo','card');
CREATE TYPE payment_status    AS ENUM ('pending','succeeded','failed','refunded');
CREATE TYPE thread_subject    AS ENUM ('booking','episode','invoice','general');

CREATE TABLE users (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email citext UNIQUE NOT NULL,
  phone text,
  password_hash text,
  staff_role staff_role,            -- NULL for clients
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE accounts (
  id uuid PRIMARY KEY,
  type account_type NOT NULL,
  name text NOT NULL,
  billing_email citext,
  student_verified_at timestamptz,  -- required for the student price
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE account_members (
  account_id uuid REFERENCES accounts(id),
  user_id uuid REFERENCES users(id),
  role member_role NOT NULL,
  can_see_billing boolean NOT NULL DEFAULT false,
  PRIMARY KEY (account_id, user_id)
);

CREATE TABLE services (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  format service_format NOT NULL,
  duration_min int NOT NULL,
  price_p int NOT NULL,
  student_price_p int,              -- e.g. 35000 = GH₵ 350
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE blackout_periods (
  id uuid PRIMARY KEY,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text
);

CREATE TABLE creator_passes (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  credits_total int NOT NULL,
  credits_used int NOT NULL DEFAULT 0 CHECK (credits_used <= credits_total),
  expires_at timestamptz,
  invoice_id uuid                   -- FK added after invoices
);

CREATE TABLE bookings (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  booked_by uuid REFERENCES users(id),
  service_id uuid NOT NULL REFERENCES services(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status booking_status NOT NULL DEFAULT 'pending_payment',
  format service_format NOT NULL,
  guests_count int NOT NULL DEFAULT 0,
  run_sheet_file_id uuid,
  price_p int NOT NULL,
  deposit_p int NOT NULL DEFAULT 0,
  pass_id uuid REFERENCES creator_passes(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- No two live bookings may overlap (btree_gist extension):
-- EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&)
--   WHERE (status IN ('pending_payment','confirmed','checked_in'));
-- pending_payment holds expire after 15 minutes (job sets them to 'cancelled').

CREATE TABLE series (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  name text NOT NULL,
  sponsorship_id uuid               -- NULL unless branded
);

CREATE TABLE episodes (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  series_id uuid REFERENCES series(id),
  title text NOT NULL,
  status episode_status NOT NULL DEFAULT 'recorded',
  due_at timestamptz,
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  revision_count int NOT NULL DEFAULT 0,
  CHECK (status <> 'delivered' OR approved_by IS NOT NULL)
);

CREATE TABLE files (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  episode_id uuid REFERENCES episodes(id),
  kind file_kind NOT NULL,
  storage_key text NOT NULL,
  bytes bigint,
  version int NOT NULL DEFAULT 1,
  uploaded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE revision_requests (
  id uuid PRIMARY KEY,
  episode_id uuid NOT NULL REFERENCES episodes(id),
  requested_by uuid NOT NULL REFERENCES users(id),
  notes text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE TABLE guest_releases (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings(id),
  guest_name text NOT NULL,
  guest_email citext,
  consented_at timestamptz,
  ip inet
);

CREATE TABLE invoices (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  number text UNIQUE NOT NULL,      -- e.g. XA-2027-0001
  kind invoice_kind NOT NULL,
  total_p int NOT NULL,
  status invoice_status NOT NULL DEFAULT 'draft',
  issued_at timestamptz,
  due_at timestamptz
);

CREATE TABLE invoice_lines (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  description text NOT NULL,
  qty int NOT NULL DEFAULT 1,
  unit_p int NOT NULL,
  booking_id uuid REFERENCES bookings(id)
);

CREATE TABLE payments (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  provider text NOT NULL DEFAULT 'paystack',
  channel payment_channel NOT NULL,
  reference text UNIQUE NOT NULL,   -- provider reference; idempotency key
  amount_p int NOT NULL,
  status payment_status NOT NULL,
  paid_at timestamptz
);

CREATE TABLE sponsorships (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  package text NOT NULL,            -- e.g. 'title', 'branded_series'
  starts_on date NOT NULL,
  ends_on date,
  value_p int NOT NULL,
  deliverables_promised jsonb       -- e.g. {"episodes": 12, "logo_mentions": 24}
);

CREATE TABLE sponsor_reports (
  id uuid PRIMARY KEY,
  sponsorship_id uuid NOT NULL REFERENCES sponsorships(id),
  month date NOT NULL,              -- first day of month
  episodes_aired int NOT NULL,
  listens int NOT NULL,
  views int NOT NULL,
  file_id uuid REFERENCES files(id),
  published_at timestamptz          -- visible to sponsor only once set
);

CREATE TABLE episode_metrics (
  episode_id uuid REFERENCES episodes(id),
  platform text NOT NULL,           -- youtube, spotify, radio, ...
  date date NOT NULL,
  listens int NOT NULL DEFAULT 0,
  views int NOT NULL DEFAULT 0,
  PRIMARY KEY (episode_id, platform, date)
);

CREATE TABLE threads (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  subject_type thread_subject NOT NULL,
  subject_id uuid
);

CREATE TABLE messages (
  id uuid PRIMARY KEY,
  thread_id uuid NOT NULL REFERENCES threads(id),
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL,
  internal boolean NOT NULL DEFAULT false,   -- staff-only when true
  file_id uuid REFERENCES files(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE consents (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  purpose text NOT NULL,            -- 'service', 'marketing', 'publish_likeness'
  granted_at timestamptz NOT NULL,
  withdrawn_at timestamptz
);

CREATE TABLE revenue_shares (
  month date PRIMARY KEY,
  gross_p int NOT NULL,
  partner_share_p int NOT NULL,     -- 30% of gross_p
  paid_at timestamptz
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  actor_id uuid REFERENCES users(id),
  action text NOT NULL,
  entity text NOT NULL,
  entity_id uuid,
  meta jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
```

### Addendum to the data model (Phase 1)

```sql
CREATE TYPE service_key AS ENUM ('studio','media_network','sponsor','pr');
CREATE TABLE account_services (
  account_id uuid REFERENCES accounts(id),
  service service_key NOT NULL,
  enabled_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz,
  PRIMARY KEY (account_id, service)
);
-- invariant: every active account has >= 1 row with disabled_at IS NULL
-- (checked in the service layer and by a deferred constraint trigger).
-- login_tokens (magic link / one-time code / password reset), sessions,
-- student_verifications, studio_settings, opening_hours,
-- webhook_events, notification_log, media_profiles (migrated subscribers).
```

Other changes: `accounts.status` becomes an enum; `bookings.price_p` records the price actually charged; CHECK `ends_at > starts_at`.

## 7. State machines

Allowed transitions only. Reject anything else in the service layer and log every transition to `audit_log`.

**Booking**

```
pending_payment -> confirmed     (payment succeeded, or pass credit used, or org deposit paid)
pending_payment -> cancelled     (hold expired after 15 min, or user cancels)
confirmed       -> checked_in    (staff/assistant at the studio)
confirmed       -> cancelled     (per booking terms; refund/credit rules TBD)
confirmed       -> no_show       (staff, after session start + grace period)
checked_in      -> completed     (staff; creates an episode in 'recorded')
```

**Episode**

```
recorded           -> editing
editing            -> client_review       (producer uploads edited files)
client_review      -> revision_requested  (client, with notes; revision_count += 1)
revision_requested -> editing
client_review      -> approved            (client; sets approved_by, approved_at)
approved           -> delivered           (DB check: approved_by must be set)
```

**Invoice**

```
draft     -> issued
issued    -> part_paid | paid | overdue | void
part_paid -> paid | overdue
overdue   -> part_paid | paid | void
```

`overdue` is set by a daily job when `due_at` has passed and the invoice is not paid.

## 8. Business rules

1. **Student price** applies only when `accounts.type = 'student'` and `student_verified_at` is set. Until verified, show the standard price and a "verify to save" prompt.
2. **Organisations:** a booking reaches `confirmed` only after its deposit invoice is `paid`.
3. **Slot holds:** a `pending_payment` booking holds its slot for 15 minutes, then expires.
4. **Creator Pass:** using a credit confirms the booking without payment and increments `credits_used` in the same transaction.
5. **Payments:** confirm via the provider's **webhook**, verified by signature. Never trust the client-side callback alone. Webhooks must be idempotent on `payments.reference`.
6. **Files:** downloads use signed URLs that expire (e.g. 15 min) and check account access before signing.
7. **Approval:** only a member of the episode's account can approve. Record who and when.
8. **Revenue share:** on the 1st of each month, compute last month's gross from succeeded payments on booking and pass invoices, then `partner_share_p = round(gross_p * 0.30)`. Accounts marks it paid by the 15th. Which invoice kinds count toward the share must be confirmed against the Radio Univers agreement.
9. **Spend sign-off** (over GH₵ 2,000) is a company rule, not a portal feature. Do not build it in v1.
10. **Consent:** record consent at signup and for guest releases. Withdrawing consent must be possible from Profile.
11. **Notifications:** booking confirmation, 24-hour reminder, episode ready for review, invoice issued, payment received, invoice overdue. Email first; SMS where the user chose it.

## 9. Build phases

### Phase 1: take money (by day 45)

- [x] Auth: sign-in, magic link, password reset, roles middleware with account scoping
- [x] Public booking page with guest checkout; account created on payment
- [x] Services, opening hours, slots, blackouts; overlap constraint
- [x] Payments (mobile money + card) with webhook confirmation
- [x] Invoices, invoice lines, PDF receipts; organisation deposits
- [x] Creator Pass purchase and credit use (pre-sales start before day 60)
- [x] Student verification flow and queue
- [x] Client pages: Dashboard, Bookings, Booking detail, New booking, Creator Pass, Billing, Profile
- [x] Back office: Calendar, Bookings, Clients, Verification, Settings, Invoices
- [x] Notifications: confirmation, reminder, receipt

> **Status (Dec 2026):** Phase 1 is built and tested (see section 12). Not yet exercised against the live Paystack API or a real
> Postgres host; all gateway behaviour was tested against a fake client and a local mock.

**Done when:** a student can book and pay by mobile money without an account, receives a receipt, sees the booking in the portal, and the slot disappears for everyone else.

### Phase 2: deliver (by day 75)

- [ ] Episode pipeline and file uploads (back office)
- [ ] Episode list and detail; approve and request revision (portal)
- [ ] Message threads with internal notes
- [ ] Organisation teams and billing permission
- [ ] Guest release forms
- [ ] Sponsor overview and monthly reports from `episode_metrics`
- [ ] Revenue share report, with read-only partner access

**Done when:** a producer uploads an edit, the client gets notified, requests one revision, approves the second version, and the episode shows as delivered with the approver recorded.

### Phase 3: after the raise (day 100 onward). Do not start yet.

- [ ] PR retainer clients: campaigns, release approvals, coverage results
- [ ] Wire and Intelligence views

## 10. Tests that must exist

- A client cannot read another account's bookings, episodes, files, invoices or messages (try each by ID).
- A client never receives a message with `internal = true`.
- An `org_member` without `can_see_billing` gets 403 on billing routes.
- Two simultaneous bookings for the same slot: exactly one succeeds.
- A replayed payment webhook does not double-credit.
- An episode cannot be set to `delivered` without `approved_by`.
- A student without verification is charged the standard price.
- A user cannot remove their last active service.
- No portal route returns journalist data about anyone but the signed-in user.
- A route is refused when the account does not have its service switched on.

## 11. Open questions

- [x] Stack and hosting (section 2)
- [x] Payment provider confirmed (Paystack)
- [ ] Cancellation and refund rules from the Studio 105.7 Booking Terms (built: cancelling a paid booking flags it for manual refund review; nothing is refunded automatically; a pass credit is not returned automatically)
- [ ] Rate card: services, durations and prices other than the GH₵ 350 student rate (dev seed has placeholders; set real ones at /admin/settings)
- [ ] Which invoice kinds count toward the 30% Radio Univers share
- [ ] Opening hours and slot length (default 60 min; hours set at /admin/settings; production starts with none, so nothing is bookable until they are set)

## 12. Phase 1 build notes (Dec 2026)

**Placeholders to confirm** (all editable at `/admin/settings`): slot length 60 min, hold 15 min, no-show grace 15 min,
organisation deposit 50%, Creator Pass 5 credits / GH₵ 1,500 / 180 days. Only the GH₵ 350 student rate and the 15-minute hold come from this spec.

**Decisions made while building**

- **Guest checkout** creates the user and account when checkout starts but they are unusable (no password, no session, no email) until a payment succeeds; the webhook then emails the magic link. An abandoned attempt is reused if the same email returns.
- **Paying after the hold expired** records the payment and flags it (`payment_after_expiry` / `payment_on_void_invoice` in `audit_log`); the booking is never auto-confirmed because the slot may be gone. Starting a payment extends a nearly-expired hold to at least 10 minutes (capped at 30 minutes after booking).
- **Organisations**: the deposit invoice (default 50%) confirms the booking when paid, then a balance invoice is issued, due at the session.
- **Pass booking** is price 0, `price_basis = 'pass'`, no deposit. A cancelled pass booking does not return its credit automatically.
- **Student price** is a snapshot on the booking (`price_p`, `price_basis`); verifying later does not change earlier bookings.
- **Webhook** verifies HMAC-SHA512 over the raw body, dedupes on `charge.success:<reference>` in the same transaction as processing, and rejects amount or currency mismatches. The browser callback page calls Paystack's verify API and goes through the same path.
- **Assistant** sees day schedule and check-in only, no prices or contact details. **Producer** sees bookings but no payment details.
- **Blackouts** never cancel bookings; the form warns about any that clash.
- **One portal**: `/login` and `/join` serve everyone. Legacy Media Network subscribers stay in Blob (the digest is unchanged) and are linked to portal users on first sign-in or when they join; journalists who join through the portal get a legacy subscriber created so they receive the digest. With `DATABASE_URL` unset the legacy site behaves exactly as before. Legacy `/admin` (shared password) is untouched; staff use `/admin/calendar` etc.
- **Not built (Phase 2)**: episodes, messages, teams, guest releases, sponsor pages, revenue share. Their tables exist.
- **Known gaps**: SMS notifications are not sent (the preference is stored); no rate limiting on sign-in or code requests beyond the 5-guess lockout on one-time codes; PDF receipts print "GHS" because the standard PDF fonts have no cedi sign; reminders run from the daily cron unless you schedule `/api/cron?task=portal` hourly.
