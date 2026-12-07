import { getStaff, load } from "../_ctx";
import { Flash, formatAccra } from "@/app/portal/_ui";
import { verificationQueue } from "@/lib/portal/verification";
import { signDownloadUrl } from "@/lib/portal/files";
import { reviewAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function VerificationQueue({ searchParams }) {
  const sp = await searchParams;
  const { scope } = await getStaff(["admin", "accounts"]);
  const rows = await load(() => verificationQueue(scope));
  const withLinks = await Promise.all(rows.map(async (r) => ({ ...r, fileUrl: r.file_id ? await signDownloadUrl(scope, r.file_id) : null })));
  return (
    <>
      <div className="pt-kicker">Accounts</div><h1 className="pt-h1">Student verification</h1>
      <Flash sp={sp} />
      {withLinks.length ? withLinks.map((v) => (
        <div className="pt-card" style={{ marginBottom: 14 }} key={v.id}>
          <div className="pt-top"><div><b>{v.account_name}</b><div className="pt-meta">{v.submitted_by_name} · {v.submitted_by_email} · sent {formatAccra(v.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}</div></div></div>
          <p className="pt-meta">University email: <b>{v.university_email || "none given"}</b>{v.fileUrl && <> · <a href={v.fileUrl}>View student ID</a> (link expires in 15 minutes)</>}</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <form action={reviewAction}><input type="hidden" name="id" value={v.id} /><input type="hidden" name="approve" value="yes" /><button className="pt-btn navy sm">Approve</button></form>
            <form action={reviewAction} className="pt-form" style={{ display: "flex", gap: 8 }}><input type="hidden" name="id" value={v.id} /><input type="text" name="note" placeholder="Why? (the student sees this)" required style={{ minWidth: 260 }} /><button className="pt-btn ghost sm">Reject</button></form>
          </div>
        </div>
      )) : <div className="pt-card"><p className="pt-empty">Nothing waiting for review.</p></div>}
    </>
  );
}
