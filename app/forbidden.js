import Link from "next/link";

export default function Forbidden() {
  return (
    <div style={{ maxWidth: 520, margin: "20vh auto", padding: 24, font: "15px/1.6 Inter,sans-serif" }}>
      <h1 style={{ font: "italic 900 30px Archivo,sans-serif", color: "#0B0C5E" }}>You don't have access to this page</h1>
      <p>Ask the account owner to give you access, or head back to your portal.</p>
      <p><Link href="/portal">Go to my portal</Link></p>
    </div>
  );
}
