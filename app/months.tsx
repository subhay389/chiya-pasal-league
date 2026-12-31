"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

type Item = { name: string; href: string; current: boolean };

export function Months({ items }: { items: Item[] }) {
  const nav = useRef<HTMLElement>(null);
  const current = items.find((i) => i.current)?.name;

  // Scrolls only the strip, so the page itself never jumps.
  useEffect(() => {
    const pill = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (!nav.current || !pill) return;
    nav.current.scrollLeft = pill.offsetLeft - (nav.current.clientWidth - pill.offsetWidth) / 2;
  }, [current]);

  return (
    <nav ref={nav} className="months" aria-label="Month">
      {items.map((i) => (
        <Link key={i.name} href={i.href} aria-current={i.current ? "page" : undefined}>
          {i.name}
        </Link>
      ))}
    </nav>
  );
}
