import { gh } from "@/lib/portal/notify";
import { formatAccra } from "@/lib/portal/time";
import { addServiceAction } from "./actions";

export { gh, formatAccra };

export const SERVICE_LABEL = { studio: "Studio 105.7", media_network: "Media Network", sponsor: "Sponsorship", pr: "PR retainer" };

export function Flash({ sp }) {
  return (<>
    {sp?.e && <div className="pt-err">{sp.e}</div>}
    {sp?.ok && <div className="pt-ok">{sp.ok}</div>}
  </>);
}

const CHIP = { confirmed: "ok", paid: "ok", succeeded: "ok", approved: "ok", completed: "ok", checked_in: "ok",
  pending_payment: "warn", issued: "warn", part_paid: "warn", pending: "warn", overdue: "bad", cancelled: "bad", no_show: "bad", void: "bad", failed: "bad", rejected: "bad" };
export const Chip = ({ status, children }) => <span className={`pt-chip ${CHIP[status] || ""}`}>{children || String(status).replace("_", " ")}</span>;

export function NeedService({ service, accountId }) {
  return (
    <div className="pt-card" style={{ maxWidth: 520 }}>
      <h2 className="pt-h2">Switch on {SERVICE_LABEL[service]}</h2>
      <p className="pt-meta">This page is part of the {SERVICE_LABEL[service]} service, which isn't on for your account yet.</p>
      <form action={addServiceAction}>
        <input type="hidden" name="accountId" value={accountId} /><input type="hidden" name="service" value={service} />
        <button className="pt-btn">Add {SERVICE_LABEL[service]}</button>
      </form>
    </div>
  );
}

export function PayChoice({ name = "channel", defaultValue = "momo" }) {
  return (
    <div>
      <label className="pt-opt"><input type="radio" name={name} value="momo" defaultChecked={defaultValue === "momo"} /><div><b>Mobile money</b><small>MTN, Telecel or AirtelTigo. You'll approve on your phone.</small></div></label>
      <label className="pt-opt"><input type="radio" name={name} value="card" defaultChecked={defaultValue === "card"} /><div><b>Card</b><small>Visa or Mastercard.</small></div></label>
    </div>
  );
}
