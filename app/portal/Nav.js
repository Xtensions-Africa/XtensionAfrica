"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function Nav({ items }) {
  const path = usePathname();
  return (
    <nav className="pt-nav">
      {items.map(([href, label]) => {
        const on = href === "/portal" ? path === "/portal" : path.startsWith(href);
        return <Link key={href} href={href} className={on ? "on" : ""}>{label}</Link>;
      })}
    </nav>
  );
}
