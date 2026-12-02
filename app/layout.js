import "./globals.css";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { logout } from "./actions";

export const metadata = {
  title: "Xtensions Africa Media Network",
  description: "Africa's trending and breaking stories, curated for journalists, editors and creators. Free daily digests by country and beat.",
  icons: { icon: "https://xtensions-africa.vercel.app/logo.png" },
};

export default async function RootLayout({ children }) {
  const user = await currentUser();
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;700;800;900&family=Inter:wght@400;500;600;700&family=Playfair+Display:ital,wght@1,500;1,700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <header className="top">
          <div className="wrap topin">
            <Link href={user ? "/dashboard" : "/"} className="brand">
              <img src="https://xtensions-africa.vercel.app/logo.png" alt="Xtensions Africa" height="30" />
              <i>Media Network</i>
            </Link>
            <nav>
              {user ? (
                <>
                  <Link href="/dashboard">My feed</Link>
                  <Link href="/preferences">Preferences</Link>
                  <Link href="/account">Account</Link>
                  <form action={logout}><button className="linkbtn">Sign out</button></form>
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
      </body>
    </html>
  );
}
