-- Xtensions Africa portal: schema (spec section 6 + addenda).
-- All times timestamptz (UTC). Money is integer pesewas (_p).

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------- Enums ----------
CREATE TYPE account_type    AS ENUM ('individual','student','organisation','sponsor','partner');
CREATE TYPE account_status  AS ENUM ('active','suspended','closed');
CREATE TYPE member_role     AS ENUM ('owner','member');
CREATE TYPE staff_role      AS ENUM ('admin','accounts','producer','assistant');
CREATE TYPE service_key     AS ENUM ('studio','media_network','sponsor','pr');
CREATE TYPE service_format  AS ENUM ('audio','video','branded');
CREATE TYPE booking_status  AS ENUM ('pending_payment','confirmed','checked_in','completed','cancelled','no_show');
CREATE TYPE episode_status  AS ENUM ('recorded','editing','client_review','revision_requested','approved','delivered');
CREATE TYPE file_kind       AS ENUM ('raw_audio','edited_audio','video','clip','thumbnail','run_sheet','report','student_id','other');
CREATE TYPE invoice_kind    AS ENUM ('booking','deposit','pass','sponsorship','retainer');
CREATE TYPE invoice_status  AS ENUM ('draft','issued','part_paid','paid','overdue','void');
CREATE TYPE payment_channel AS ENUM ('momo','card');
CREATE TYPE payment_status  AS ENUM ('pending','succeeded','failed','refunded');
CREATE TYPE thread_subject  AS ENUM ('booking','episode','invoice','general');
CREATE TYPE token_purpose   AS ENUM ('magic','otp','reset');
CREATE TYPE verify_status   AS ENUM ('pending','approved','rejected');

-- ---------- Identity ----------
CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL,
  email             citext UNIQUE NOT NULL,
  phone             text,
  password_hash     text,
  staff_role        staff_role,                 -- NULL for clients
  email_verified_at timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  last_login_at     timestamptz
);

CREATE TABLE accounts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type                account_type NOT NULL,
  name                text NOT NULL,
  billing_email       citext,
  student_verified_at timestamptz,              -- required for the student price
  status              account_status NOT NULL DEFAULT 'active',
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE account_members (
  account_id      uuid NOT NULL REFERENCES accounts(id),
  user_id         uuid NOT NULL REFERENCES users(id),
  role            member_role NOT NULL,
  can_see_billing boolean NOT NULL DEFAULT false,
  PRIMARY KEY (account_id, user_id)
);
CREATE INDEX account_members_user_idx ON account_members(user_id);

-- Services (modules) switched on per account. At least one must stay active.
CREATE TABLE account_services (
  account_id  uuid NOT NULL REFERENCES accounts(id),
  service     service_key NOT NULL,
  enabled_at  timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz,
  PRIMARY KEY (account_id, service)
);

CREATE FUNCTION enforce_min_one_service() RETURNS trigger AS $$
DECLARE acc uuid := COALESCE(NEW.account_id, OLD.account_id);
BEGIN
  IF EXISTS (SELECT 1 FROM accounts WHERE id = acc AND status = 'active')
     AND NOT EXISTS (SELECT 1 FROM account_services WHERE account_id = acc AND disabled_at IS NULL) THEN
    RAISE EXCEPTION 'account % must keep at least one active service', acc
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER account_services_min_one
  AFTER UPDATE OR DELETE ON account_services
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION enforce_min_one_service();

-- Personal Media Network profile (migrated journalist subscribers). Private to the user and staff.
CREATE TABLE media_profiles (
  user_id     uuid PRIMARY KEY REFERENCES users(id),
  legacy_key  text UNIQUE,                       -- id in the old Blob store
  prefs       jsonb NOT NULL DEFAULT '{}'::jsonb,
  status      text NOT NULL DEFAULT 'active',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE login_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  purpose    token_purpose NOT NULL,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_tokens_hash_idx ON login_tokens(token_hash);

CREATE TABLE consents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id),
  purpose      text NOT NULL,                    -- 'service', 'marketing', 'publish_likeness'
  granted_at   timestamptz NOT NULL,
  withdrawn_at timestamptz
);
CREATE INDEX consents_user_idx ON consents(user_id);

-- ---------- Studio catalogue and settings ----------
CREATE TABLE services (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text NOT NULL,
  format           service_format NOT NULL,
  duration_min     int NOT NULL CHECK (duration_min > 0),
  price_p          int NOT NULL CHECK (price_p >= 0),
  student_price_p  int CHECK (student_price_p >= 0),   -- e.g. 35000 = GH₵ 350
  active           boolean NOT NULL DEFAULT true
);

CREATE TABLE blackout_periods (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL,
  ends_at   timestamptz NOT NULL,
  reason    text,
  CHECK (ends_at > starts_at)
);

-- Opening hours in Africa/Accra local time. weekday: 0 = Sunday .. 6 = Saturday.
CREATE TABLE opening_hours (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  weekday int NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  opens   time NOT NULL,
  closes  time NOT NULL,
  CHECK (closes > opens)
);

CREATE TABLE studio_settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

-- ---------- Money ----------
CREATE TABLE invoices (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id),
  number    text UNIQUE NOT NULL,                -- e.g. XA-2027-0001
  kind      invoice_kind NOT NULL,
  total_p   int NOT NULL CHECK (total_p >= 0),
  status    invoice_status NOT NULL DEFAULT 'draft',
  issued_at timestamptz,
  due_at    timestamptz
);
CREATE INDEX invoices_account_idx ON invoices(account_id);
CREATE INDEX invoices_due_idx ON invoices(due_at) WHERE status IN ('issued','part_paid');

CREATE TABLE invoice_counters (
  year int PRIMARY KEY,
  n    int NOT NULL
);
CREATE FUNCTION next_invoice_number() RETURNS text AS $$
DECLARE y int := EXTRACT(YEAR FROM (now() AT TIME ZONE 'Africa/Accra'))::int; k int;
BEGIN
  INSERT INTO invoice_counters(year, n) VALUES (y, 1)
  ON CONFLICT (year) DO UPDATE SET n = invoice_counters.n + 1
  RETURNING n INTO k;
  RETURN 'XA-' || y || '-' || lpad(k::text, 4, '0');
END $$ LANGUAGE plpgsql;

CREATE TABLE creator_passes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   uuid NOT NULL REFERENCES accounts(id),
  credits_total int NOT NULL CHECK (credits_total > 0),
  credits_used int NOT NULL DEFAULT 0 CHECK (credits_used >= 0),
  expires_at   timestamptz,
  invoice_id   uuid REFERENCES invoices(id),
  CHECK (credits_used <= credits_total)
);
CREATE INDEX creator_passes_account_idx ON creator_passes(account_id);

-- ---------- Bookings ----------
CREATE TABLE bookings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        uuid NOT NULL REFERENCES accounts(id),
  booked_by         uuid REFERENCES users(id),
  service_id        uuid NOT NULL REFERENCES services(id),
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  status            booking_status NOT NULL DEFAULT 'pending_payment',
  format            service_format NOT NULL,
  guests_count      int NOT NULL DEFAULT 0 CHECK (guests_count >= 0),
  run_sheet_file_id uuid,
  price_p           int NOT NULL CHECK (price_p >= 0),     -- price actually charged
  price_basis       text NOT NULL DEFAULT 'standard',      -- 'standard' | 'student' | 'pass'
  deposit_p         int NOT NULL DEFAULT 0 CHECK (deposit_p >= 0),
  pass_id           uuid REFERENCES creator_passes(id),
  hold_expires_at   timestamptz,                           -- set while pending_payment
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  -- No two live bookings may overlap (one studio).
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&)
    WHERE (status IN ('pending_payment','confirmed','checked_in'))
);
CREATE INDEX bookings_account_idx ON bookings(account_id, starts_at);
CREATE INDEX bookings_hold_idx ON bookings(hold_expires_at) WHERE status = 'pending_payment';

-- ---------- Invoices detail and payments ----------
CREATE TABLE invoice_lines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id  uuid NOT NULL REFERENCES invoices(id),
  description text NOT NULL,
  qty         int NOT NULL DEFAULT 1 CHECK (qty > 0),
  unit_p      int NOT NULL CHECK (unit_p >= 0),
  booking_id  uuid REFERENCES bookings(id)
);
CREATE INDEX invoice_lines_invoice_idx ON invoice_lines(invoice_id);

CREATE TABLE payments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  provider   text NOT NULL DEFAULT 'paystack',
  channel    payment_channel NOT NULL,
  reference  text UNIQUE NOT NULL,                -- provider reference; idempotency key
  amount_p   int NOT NULL CHECK (amount_p > 0),
  status     payment_status NOT NULL,
  paid_at    timestamptz
);
CREATE INDEX payments_invoice_idx ON payments(invoice_id);

CREATE TABLE webhook_events (
  id           bigserial PRIMARY KEY,
  provider     text NOT NULL,
  event_key    text NOT NULL,                     -- provider event + reference
  payload      jsonb NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (provider, event_key)
);

-- ---------- Student verification ----------
CREATE TABLE student_verifications (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       uuid NOT NULL REFERENCES accounts(id),
  submitted_by     uuid NOT NULL REFERENCES users(id),
  university_email citext,
  file_id          uuid,                           -- uploaded student ID (files.id), set after files exists
  status           verify_status NOT NULL DEFAULT 'pending',
  reviewed_by      uuid REFERENCES users(id),
  reviewed_at      timestamptz,
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (university_email IS NOT NULL OR file_id IS NOT NULL)
);
CREATE INDEX student_verifications_status_idx ON student_verifications(status);

-- ---------- Delivery (Phase 2 tables, created now so the schema matches the spec) ----------
CREATE TABLE sponsorships (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id            uuid NOT NULL REFERENCES accounts(id),
  package               text NOT NULL,
  starts_on             date NOT NULL,
  ends_on               date,
  value_p               int NOT NULL,
  deliverables_promised jsonb
);

CREATE TABLE series (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     uuid NOT NULL REFERENCES accounts(id),
  name           text NOT NULL,
  sponsorship_id uuid REFERENCES sponsorships(id)
);

CREATE TABLE episodes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id     uuid NOT NULL REFERENCES bookings(id),
  account_id     uuid NOT NULL REFERENCES accounts(id),
  series_id      uuid REFERENCES series(id),
  title          text NOT NULL,
  status         episode_status NOT NULL DEFAULT 'recorded',
  due_at         timestamptz,
  approved_by    uuid REFERENCES users(id),
  approved_at    timestamptz,
  revision_count int NOT NULL DEFAULT 0,
  CHECK (status <> 'delivered' OR approved_by IS NOT NULL)
);
CREATE INDEX episodes_account_idx ON episodes(account_id);

CREATE TABLE files (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES accounts(id),
  episode_id  uuid REFERENCES episodes(id),
  kind        file_kind NOT NULL,
  storage_key text NOT NULL,
  bytes       bigint,
  version     int NOT NULL DEFAULT 1,
  uploaded_by uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_account_idx ON files(account_id);

ALTER TABLE bookings ADD CONSTRAINT bookings_run_sheet_fk FOREIGN KEY (run_sheet_file_id) REFERENCES files(id);
ALTER TABLE student_verifications ADD CONSTRAINT student_verifications_file_fk FOREIGN KEY (file_id) REFERENCES files(id);

CREATE TABLE revision_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  episode_id   uuid NOT NULL REFERENCES episodes(id),
  requested_by uuid NOT NULL REFERENCES users(id),
  notes        text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz
);

CREATE TABLE guest_releases (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id  uuid NOT NULL REFERENCES bookings(id),
  guest_name  text NOT NULL,
  guest_email citext,
  consented_at timestamptz,
  ip          inet
);

CREATE TABLE sponsor_reports (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sponsorship_id uuid NOT NULL REFERENCES sponsorships(id),
  month          date NOT NULL,
  episodes_aired int NOT NULL,
  listens        int NOT NULL,
  views          int NOT NULL,
  file_id        uuid REFERENCES files(id),
  published_at   timestamptz
);

CREATE TABLE episode_metrics (
  episode_id uuid NOT NULL REFERENCES episodes(id),
  platform   text NOT NULL,
  date       date NOT NULL,
  listens    int NOT NULL DEFAULT 0,
  views      int NOT NULL DEFAULT 0,
  PRIMARY KEY (episode_id, platform, date)
);

CREATE TABLE threads (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   uuid NOT NULL REFERENCES accounts(id),
  subject_type thread_subject NOT NULL,
  subject_id   uuid
);
CREATE INDEX threads_account_idx ON threads(account_id);

CREATE TABLE messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id  uuid NOT NULL REFERENCES threads(id),
  author_id  uuid NOT NULL REFERENCES users(id),
  body       text NOT NULL,
  internal   boolean NOT NULL DEFAULT false,     -- staff-only when true
  file_id    uuid REFERENCES files(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_thread_idx ON messages(thread_id, created_at);

CREATE TABLE revenue_shares (
  month           date PRIMARY KEY,
  gross_p         int NOT NULL,
  partner_share_p int NOT NULL,
  paid_at         timestamptz
);

-- ---------- Audit and notifications ----------
CREATE TABLE audit_log (
  id        bigserial PRIMARY KEY,
  actor_id  uuid REFERENCES users(id),
  action    text NOT NULL,
  entity    text NOT NULL,
  entity_id uuid,
  meta      jsonb,
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_log(entity, entity_id);

CREATE TABLE notification_log (
  id      bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  kind    text NOT NULL,                         -- 'booking_confirmed', 'reminder_24h', 'receipt', ...
  ref_id  uuid NOT NULL,
  channel text NOT NULL DEFAULT 'email',
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, ref_id, channel)                 -- one send per event
);
