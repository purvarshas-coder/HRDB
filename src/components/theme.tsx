"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { THEME_KEY as KEY } from "./theme-script";

export type ThemePref = "light" | "dark" | "system";


function apply(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>("system");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the stored choice after hydration
    setPref((localStorage.getItem(KEY) as ThemePref | null) ?? "system");
  }, []);
  useEffect(() => {
    if (pref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [pref]);
  const set = (p: ThemePref) => {
    localStorage.setItem(KEY, p);
    setPref(p);
    apply(p);
  };
  return [pref, set] as const;
}

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [pref, set] = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className={`inline-flex items-center gap-0.5 rounded-lg p-0.5 ${compact ? "bg-[#fff]/5" : "bg-slate-100"}`}>
      {OPTIONS.map((o) => {
        const active = pref === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={`${o.label} theme`}
            onClick={() => set(o.value)}
            className={`flex size-7 items-center justify-center rounded-md transition ${
              compact
                ? active
                  ? "bg-[#fff]/15 text-[#ffffff]"
                  : "text-[#8b93a7] hover:text-[#ffffff]"
                : active
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-900"
            }`}
          >
            <o.icon className="size-3.5" aria-hidden />
            <span className="sr-only">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
