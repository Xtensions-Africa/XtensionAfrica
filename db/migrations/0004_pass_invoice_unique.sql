-- One pass per paid invoice (fulfilment must be idempotent), and pass bookings are priced as such.
CREATE UNIQUE INDEX creator_passes_invoice_uidx ON creator_passes(invoice_id) WHERE invoice_id IS NOT NULL;
ALTER TABLE bookings ADD CONSTRAINT bookings_pass_basis CHECK (pass_id IS NULL OR price_basis = 'pass');
