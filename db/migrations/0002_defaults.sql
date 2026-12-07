-- Settings defaults. Values marked PLACEHOLDER must be confirmed by the business
-- and are editable at /admin/settings.
INSERT INTO studio_settings(key, value) VALUES
  ('slot_length_min',   '60'),     -- PLACEHOLDER: open question in spec section 11
  ('hold_minutes',      '15'),     -- spec section 7
  ('no_show_grace_min', '15'),     -- PLACEHOLDER
  ('org_deposit_pct',   '50'),     -- PLACEHOLDER
  ('pass_credits',      '5'),      -- from mockup ("3 of 5 credits")
  ('pass_price_p',      '150000'), -- PLACEHOLDER
  ('pass_valid_days',   '180'),    -- PLACEHOLDER
  ('timezone',          '"Africa/Accra"');
