"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { NAV_ITEMS } from "./nav";

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <ul className="space-y-0.5">
      {NAV_ITEMS.map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={onNavigate}
              className={`flex items-center justify-between rounded-md px-3 py-2 text-sm ${
                active ? "bg-indigo-50 font-medium text-indigo-800" : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span>{item.label}</span>
              {item.phase ? (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">P{item.phase}</span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function UserBlock({ name, roleLabel }: { name: string; roleLabel: string }) {
  return (
    <div className="border-t border-slate-200 p-3">
      <p className="truncate text-sm font-medium text-slate-900">{name}</p>
      <p className="truncate text-xs text-slate-500">{roleLabel}</p>
      <form action="/auth/signout" method="post" className="mt-2">
        <button className="btn-ghost w-full justify-start px-2 py-1 text-xs" type="submit">
          Sign out
        </button>
      </form>
    </div>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 px-4 py-4">
      <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">HD</span>
      <span className="font-semibold text-slate-900">Hiring Dashboard</span>
    </Link>
  );
}

export function Sidebar({ name, roleLabel }: { name: string; roleLabel: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Desktop */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <Brand />
        <nav className="flex-1 overflow-y-auto px-2 pb-4" aria-label="Main">
          <NavLinks pathname={pathname} />
        </nav>
        <UserBlock name={name} roleLabel={roleLabel} />
      </aside>

      {/* Mobile */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white lg:hidden">
        <Brand />
        <button
          type="button"
          className="btn-ghost mr-2"
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Close" : "Menu"}
        </button>
      </div>
      {open ? (
        <div id="mobile-nav" className="fixed inset-x-0 top-16 bottom-0 z-20 flex flex-col overflow-y-auto bg-white lg:hidden">
          <nav className="flex-1 px-2 py-2" aria-label="Main">
            <NavLinks pathname={pathname} onNavigate={() => setOpen(false)} />
          </nav>
          <UserBlock name={name} roleLabel={roleLabel} />
        </div>
      ) : null}
    </>
  );
}
