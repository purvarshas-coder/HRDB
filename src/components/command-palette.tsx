"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Briefcase, CornerDownLeft, ListTodo, Moon, Search, Sun, UserPlus, Users, type LucideIcon } from "lucide-react";
import { NAV_ITEMS } from "./nav";

type Command = { id: string; label: string; group: string; icon: LucideIcon; hint?: string; run: () => void };

export function CommandPalette({ canCreate }: { canCreate: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const show = () => {
      setQuery("");
      setIndex(0);
      setOpen(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show();
      }
    };
    const onOpen = show;
    window.addEventListener("keydown", onKey);
    window.addEventListener("open-command-palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("open-command-palette", onOpen);
    };
  }, []);

  const commands = useMemo<Command[]>(() => {
    const go = (href: string) => () => {
      setOpen(false);
      router.push(href);
    };
    const q = query.trim();
    const list: Command[] = [];
    if (q) {
      list.push(
        { id: "s-cand", label: `Search talent for “${q}”`, group: "Search", icon: Users, run: go(`/candidates?q=${encodeURIComponent(q)}`) },
        { id: "s-job", label: `Search vacancies for “${q}”`, group: "Search", icon: Briefcase, run: go(`/jobs?q=${encodeURIComponent(q)}`) },
      );
    }
    if (canCreate) {
      list.push(
        { id: "a-job", label: "Create a vacancy", group: "Quick actions", icon: Briefcase, run: go("/jobs/new") },
        { id: "a-cand", label: "Add a candidate", group: "Quick actions", icon: UserPlus, run: go("/candidates/new") },
        { id: "a-task", label: "Create a task", group: "Quick actions", icon: ListTodo, run: go("/tasks") },
      );
    }
    const dark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
    list.push({
      id: "a-theme",
      label: dark ? "Switch to light theme" : "Switch to dark theme",
      group: "Quick actions",
      icon: dark ? Sun : Moon,
      run: () => {
        const next = dark ? "light" : "dark";
        localStorage.setItem("hd-theme", next);
        document.documentElement.classList.toggle("dark", next === "dark");
        setOpen(false);
      },
    });
    list.push(...NAV_ITEMS.map((n) => ({ id: n.href, label: n.label, group: "Go to", icon: n.icon, hint: n.phase ? `Phase ${n.phase}` : undefined, run: go(n.href) })));
    if (!q) return list;
    const lower = q.toLowerCase();
    return list.filter((c) => c.group === "Search" || c.label.toLowerCase().includes(lower));
  }, [query, canCreate, router]);

  if (!open) return null;
  const active = Math.min(index, commands.length - 1);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => (i + 1) % commands.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => (i - 1 + commands.length) % commands.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      commands[active]?.run();
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Command palette">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[#020617]/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
      <div className="relative w-full max-w-xl animate-fade-up overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-100 px-4">
          <Search className="size-5 text-slate-400" aria-hidden />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Search candidates, vacancies, or jump to a page…"
            className="h-14 flex-1 bg-transparent text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
            aria-label="Command"
          />
          <kbd className="hidden rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500 sm:inline">Esc</kbd>
        </div>
        <ul className="scroll-thin max-h-[50vh] overflow-y-auto p-2" role="listbox">
          {commands.length === 0 ? <li className="px-3 py-6 text-center text-sm text-slate-500">No matches</li> : null}
          {commands.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <li key={c.id} role="option" aria-selected={i === active}>
                {header ? <p className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{header}</p> : null}
                <button
                  type="button"
                  onMouseMove={() => setIndex(i)}
                  onClick={c.run}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${i === active ? "bg-indigo-50 text-indigo-900" : "text-slate-700"}`}
                >
                  <c.icon className={`size-4 ${i === active ? "text-indigo-600" : "text-slate-400"}`} aria-hidden />
                  <span className="flex-1">{c.label}</span>
                  {c.hint ? <span className="text-xs text-slate-400">{c.hint}</span> : null}
                  {i === active ? <CornerDownLeft className="size-3.5 text-indigo-500" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
          <span>↑↓ to navigate</span>
          <span>Enter to open</span>
          <span className="ml-auto">Ctrl K / ⌘K anywhere</span>
        </div>
      </div>
    </div>
  );
}
