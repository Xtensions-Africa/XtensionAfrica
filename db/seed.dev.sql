-- DEV ONLY placeholder rate card and hours. Not a migration: do not run in production.
-- Only the GH₵ 350 student rate comes from the spec; everything else is a guess.
INSERT INTO services(name, format, duration_min, price_p, student_price_p) VALUES
  ('Audio podcast · 60 min', 'audio',   60, 45000, 35000),
  ('Video podcast · 60 min', 'video',   60, 70000, 35000),
  ('Branded session · 90 min','branded', 90, 150000, NULL);

INSERT INTO opening_hours(weekday, opens, closes)
SELECT d, '09:00', '18:00' FROM generate_series(1, 6) d;   -- Mon-Sat
