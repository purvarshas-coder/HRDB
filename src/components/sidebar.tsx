"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Menu, Search, X } from "lucide-react";
import { NAV_GROUPS } from "./nav";
import { ThemeToggle } from "./theme";
import { initials } from "./initials";

export type NavCounts = { tasks: number; leads: number; approvals: number };

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({ pathname, counts, onNavigate }: { pathname: string; counts: NavCounts; onNavigate?: () => void }) {
  return (
    <div className="space-y-5">
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-[#5d6680] uppercase">{group.label}</p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(pathname, item.href);
              const count = item.badge ? counts[item.badge] : 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={onNavigate}
                    className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${
                      active ? "bg-[#fff]/[0.08] font-medium text-[#ffffff]" : "text-[#a3abbf] hover:bg-[#fff]/[0.04] hover:text-[#ffffff]"
                    }`}
                  >
                    {active ? <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-[#818cf8]" aria-hidden /> : null}
                    <item.icon className={`size-[18px] shrink-0 ${active ? "text-[#a5b4fc]" : "text-[#6b7490] group-hover:text-[#c7cfe0]"}`} aria-hidden />
                    <span className="flex-1 truncate">{item.label}</span>
                    {count > 0 ? (
                      <span className="rounded-full bg-[#6366f1] px-1.5 py-px text-[10px] font-semibold text-[#ffffff] tabular-nums">{count}</span>
                    ) : item.phase ? (
                      <span className="rounded-md bg-[#fff]/[0.06] px-1.5 py-px text-[10px] font-medium text-[#6b7490]">P{item.phase}</span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function UserBlock({ name, roleLabel }: { name: string; roleLabel: string }) {
  return (
    <div className="m-3 rounded-xl border border-[#fff]/[0.06] bg-[#fff]/[0.03] p-3">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-[#6366f1] to-[#a855f7] text-xs font-semibold text-[#ffffff]">
          {initials(name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[#eef1f7]">{name}</p>
          <p className="truncate text-xs text-[#6b7490]">{roleLabel}</p>
        </div>
        <form action="/auth/signout" method="post">
          <button type="submit" title="Sign out" className="flex size-8 items-center justify-center rounded-lg text-[#6b7490] transition hover:bg-[#fff]/[0.06] hover:text-[#ffffff]">
            <LogOut className="size-4" aria-hidden />
            <span className="sr-only">Sign out</span>
          </button>
        </form>
      </div>
      <div className="mt-3 flex items-center justify-between">
        <span className="text-xs text-[#6b7490]">Theme</span>
        <ThemeToggle compact />
      </div>
    </div>
  );
}

export function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-5 py-5">
      <span className="relative flex size-9 items-center justify-center rounded-xl bg-linear-to-br from-[#6366f1] via-[#8b5cf6] to-[#d946ef] text-sm font-bold text-[#ffffff] shadow-[0_4px_16px_-2px_rgb(139_92_246/0.6)]">
        H
      </span>
      <span className="leading-tight">
        <span className="block text-[15px] font-semibold text-[#ffffff]">Hiring Dashboard</span>
        <span className="block text-[11px] text-[#6b7490]">Recruitment OS</span>
      </span>
    </Link>
  );
}

function openPalette() {
  window.dispatchEvent(new Event("open-command-palette"));
}

const PANEL = "flex flex-col bg-[#0b0f1c] bg-[radial-gradient(400px_240px_at_0%_0%,rgb(99_102_241/0.16),transparent)]";

export function Sidebar({ name, roleLabel, counts }: { name: string; roleLabel: string; counts: NavCounts }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {/* Desktop */}
      <aside className={`fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-[#1a2033] lg:flex ${PANEL}`}>
        <Brand />
        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={openPalette}
            className="flex w-full items-center gap-2 rounded-lg border border-[#fff]/[0.07] bg-[#fff]/[0.04] px-3 py-2 text-sm text-[#6b7490] transition hover:border-[#fff]/[0.14] hover:text-[#c7cfe0]"
          >
            <Search className="size-4" aria-hidden />
            <span className="flex-1 text-left">Search or jump to…</span>
            <kbd className="rounded border border-[#fff]/10 px-1.5 font-sans text-[10px]">Ctrl K</kbd>
          </button>
        </div>
        <nav className="scroll-thin flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
          <NavLinks pathname={pathname} counts={counts} />
        </nav>
        <UserBlock name={name} roleLabel={roleLabel} />
      </aside>

      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-[#1a2033] bg-[#0b0f1c] lg:hidden">
        <Brand />
        <div className="mr-2 flex items-center gap-1">
          <button type="button" onClick={openPalette} className="flex size-10 items-center justify-center rounded-lg text-[#a3abbf] hover:text-[#ffffff]">
            <Search className="size-5" aria-hidden />
            <span className="sr-only">Search</span>
          </button>
          <button
            type="button"
            className="flex size-10 items-center justify-center rounded-lg text-[#a3abbf] hover:text-[#ffffff]"
            aria-expanded={open}
            aria-controls="mobile-nav"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
            <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
          </button>
        </div>
      </div>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-[#000000]/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div id="mobile-nav" className={`absolute inset-y-0 left-0 w-[86%] max-w-xs animate-fade-up shadow-2xl ${PANEL}`}>
            <Brand />
            <nav className="scroll-thin flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
              <NavLinks pathname={pathname} counts={counts} onNavigate={() => setOpen(false)} />
            </nav>
            <UserBlock name={name} roleLabel={roleLabel} />
          </div>
        </div>
      ) : null}
    </>
  );
}
