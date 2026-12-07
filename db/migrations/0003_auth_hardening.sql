-- OTP brute-force limit, and race-safe "at least one service" rule.
ALTER TABLE login_tokens ADD COLUMN attempts int NOT NULL DEFAULT 0;

-- Lock the account row first so two concurrent removals serialise
-- (otherwise each sees the other service still active and both commit).
CREATE OR REPLACE FUNCTION enforce_min_one_service() RETURNS trigger AS $$
DECLARE acc uuid := COALESCE(NEW.account_id, OLD.account_id);
BEGIN
  PERFORM 1 FROM accounts WHERE id = acc FOR UPDATE;
  IF EXISTS (SELECT 1 FROM accounts WHERE id = acc AND status = 'active')
     AND NOT EXISTS (SELECT 1 FROM account_services WHERE account_id = acc AND disabled_at IS NULL) THEN
    RAISE EXCEPTION 'account % must keep at least one active service', acc
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
