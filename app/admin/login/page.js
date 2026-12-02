import { adminLogin } from "../../actions";
import { Msg } from "../../_ui";

export const metadata = { title: "Admin · Xtensions Media Network", robots: { index: false } };

export default async function AdminLogin({ searchParams }) {
  const sp = await searchParams;
  return (
    <div className="page"><div className="wrap narrow">
      <div className="step">Xtensions desk</div>
      <h1 style={{ fontSize: 36 }}>Admin sign-in</h1>
      <Msg sp={sp} />
      <form action={adminLogin} className="panel">
        <label className="f">Admin password</label><input type="password" name="password" required autoComplete="current-password" />
        <p style={{ marginTop: 18 }}><button className="btn navy">Enter</button></p>
      </form>
    </div></div>
  );
}
