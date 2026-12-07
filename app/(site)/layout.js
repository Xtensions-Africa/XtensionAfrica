import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { logout } from "@/app/actions";
import { currentPortalUser } from "@/lib/portal/session";
import { portalEnabled } from "@/lib/legacy-bridge";

// Media Network chrome (header + footer). The portal has its own layout under app/(portal).
export default async function SiteLayout({ children }) {
  const user = await currentUser();
  const portalUser = portalEnabled() ? await currentPortalUser().catch(() => null) : null;
  return (
    <>
      <header className="top">
        <div className="wrap topin">
          <Link href={user ? "/dashboard" : "/"} className="brand">
            <img src="https://xtensions-africa.vercel.app/logo.png" alt="Xtensions Africa" height="30" />
            <i>Media Network</i>
          </Link>
          <nav>
            {user ? (
              <>
                {portalUser && <Link href="/portal">My portal</Link>}
                <Link href="/dashboard">My feed</Link>
                <Link href="/preferences">Preferences</Link>
                <Link href="/account">Account</Link>
                <form action={logout}><button className="linkbtn">Sign out</button></form>
              </>
            ) : portalUser ? (
              <>
                <Link href="/portal" className="btn sm">My portal</Link>
              </>
            ) : (
              <>
                <Link href="/login">Sign in</Link>
                <Link href="/join" className="btn sm">Join free</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="foot">
        <div className="wrap footin">
          <div><b>Xtensions Africa</b> · 11 Purple Street, Accra · <a href="https://www.xtensions.live">www.xtensions.live</a></div>
          <div className="muted">Reach beyond, always… · Stories link to their original publishers. <Link href="/privacy">Privacy</Link></div>
        </div>
      </footer>
    </>
  );
}
