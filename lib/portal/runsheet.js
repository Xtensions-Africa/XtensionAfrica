import { tx } from "./db.js";
import { audit } from "./audit.js";
import { conflict } from "./errors.js";
import { getBooking } from "./data.js";
import { requireService } from "./policy.js";
import { saveUpload } from "./files.js";

/** Attach (or replace) the run sheet for an upcoming booking. */
export async function attachRunSheet(scope, bookingId, upload) {
  const b = await getBooking(scope, bookingId);              // account-scoped
  requireService(scope, b.account_id, "studio");
  if (!["pending_payment", "confirmed"].includes(b.status)) throw conflict("Run sheets can only be added to upcoming sessions");
  return tx(async (db) => {
    const f = await saveUpload(db, { accountId: b.account_id, kind: "run_sheet", bytes: upload.bytes, contentType: upload.contentType, uploadedBy: scope.user.id });
    await db.query("UPDATE bookings SET run_sheet_file_id=$2 WHERE id=$1", [bookingId, f.id]);
    await audit(db, scope.user.id, "run_sheet_attached", "booking", bookingId, { file_id: f.id });
    return f;
  });
}
