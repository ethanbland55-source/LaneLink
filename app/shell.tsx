"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import "./ui/net";
import { Lock } from "./lock";
import { Fresh } from "./fresh";
import { Sync } from "./sync";
import { AreaTour, forgetShown } from "./ui/tour";
import { IconCalendar, IconFuel, IconGym, IconSwim, IconUser } from "./ui/icons";

export type Area = "nutrition" | "swim" | "gym" | "season" | "setup";

export function areaOf(path: string): Area {
  if (path.startsWith("/swim")) return "swim";
  if (path.startsWith("/gym")) return "gym";
  if (path.startsWith("/season")) return "season";
  if (path.startsWith("/me")) return "setup";
  return "nutrition";
}

const DOCK = [
  { href: "/", area: "nutrition" as Area, label: "Fuel", Icon: IconFuel },
  { href: "/swim", area: "swim" as Area, label: "Swim", Icon: IconSwim },
  { href: "/gym", area: "gym" as Area, label: "Gym", Icon: IconGym },
];

/**
 * The chrome: the area light, the dock, and the two corner doors (season
 * calendar, and you). The sign-in and lock screens are full-bleed and get none
 * of it. The workout screen hides the dock itself (see `data-focus`).
 */
export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const area = areaOf(path);

  useEffect(() => {
    document.body.dataset.area = area;
  }, [area]);
  // Whoever signs in next might be somebody else.
  useEffect(() => {
    if (path === "/login" || path === "/unlock") forgetShown();
  }, [path]);

  if (path === "/login" || path === "/unlock") {
    return (
      <>
        <Fresh />
        {children}
      </>
    );
  }

  if (path === "/welcome") {
    return (
      <>
        <Fresh />
        <Lock />
        {children}
      </>
    );
  }

  return (
    <>
      <Fresh />
      <Lock />
      <Sync />
      <AreaTour />
      <div className="corner fixed right-3 z-30 flex gap-2 safe-t" style={{ top: 0 }}>
        <Link
          href="/season"
          aria-label="Season calendar"
          aria-current={area === "season" ? "page" : undefined}
          className="glass press mt-3 grid h-11 w-11 place-items-center rounded-full text-[var(--color-mut)] aria-[current=page]:text-white"
        >
          <IconCalendar size={20} />
        </Link>
        <Link
          href="/me"
          aria-label="You and settings"
          aria-current={area === "setup" ? "page" : undefined}
          className="glass press mt-3 grid h-11 w-11 place-items-center rounded-full text-[var(--color-mut)] aria-[current=page]:text-white"
        >
          <IconUser size={20} />
        </Link>
      </div>

      <main className="page mx-auto max-w-[980px] px-4 safe-t sm:px-6">{children}</main>

      <nav className="dock glass no-print" aria-label="Areas">
        {DOCK.map(({ href, area: a, label, Icon }) => (
          <Link key={a} href={href} aria-current={area === a ? "page" : undefined} className="press">
            <Icon size={22} />
            <span className="lbl">{label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
