// Append to audit_log using the caller's client so it commits with the change.
export async function audit(db, actorId, action, entity, entityId, meta = null) {
  await db.query(
    "INSERT INTO audit_log(actor_id,action,entity,entity_id,meta) VALUES ($1,$2,$3,$4,$5)",
    [actorId || null, action, entity, entityId || null, meta ? JSON.stringify(meta) : null]
  );
}
