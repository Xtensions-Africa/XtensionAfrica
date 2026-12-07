import Link from "next/link";
import "../portal/portal.css";

export const metadata = { title: "Book Studio 105.7 · Xtensions Africa" };

export default function StudioLayout({ children }) {
  return (
    <div className="pt-pub">
      <div className="pt-pubtop">
        <Link href="/" style={{ font: "italic 800 22px Archivo,sans-serif" }}>Xtensions <span style={{ font: "600 10px Inter", letterSpacing: ".18em", color: "#C8A55C" }}>AFRICA · STUDIO 105.7</span></Link>
        <Link href="/login">Sign in</Link>
      </div>
      <div className="pt-pubwrap">{children}</div>
    </div>
  );
}
