import Link from "next/link";
import { getStaff, load } from "../_ctx";
import { Chip, formatAccra } from "@/app/portal/_ui";
import { listClients } from "@/lib/portal/admin";

export const dynamic = "force-dynamic";

export default async function Clients({ searchParams }) {
  const sp = await searchParams;
  const { scope } = await getStaff(["admin", "accounts"]);
  const rows = await load(() => listClients(scope, { q: sp.q || undefined }));
  return (
    <>
      <div className="pt-kicker">Accounts</div><h1 className="pt-h1">Clients</h1>
      <form method="get" className="pt-form" style={{ display: "flex", gap: 10, marginBottom: 12, alignItems: "end" }}>
        <div><label className="f">Search</label><input type="text" name="q" defaultValue={sp.q || ""} placeholder="Account, name or email" /></div><button className="pt-btn ghost sm">Search</button>
      </form>
      <div className="pt-card"><table className="pt-table"><thead><tr><th>Account</th><th>Type</th><th>Services</th><th className="r">Bookings</th><th>Joined</th></tr></thead><tbody>
        {rows.map((c) => (
          <tr key={c.id}><td><Link href={`/admin/clients/${c.id}`}>{c.name}</Link>{c.type === "student" && (c.student_verified_at ? <Chip status="approved">verified</Chip> : <Chip status="pending">unverified</Chip>)}</td>
            <td>{c.type}</td><td>{c.services || "-"}</td><td className="r">{c.bookings}</td><td>{formatAccra(c.created_at, { day: "numeric", month: "short", year: "numeric" })}</td></tr>
        ))}
      </tbody></table>{!rows.length && <p className="pt-empty">No clients found.</p>}</div>
    </>
  );
}
