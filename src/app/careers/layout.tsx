import Link from "next/link";
import { Briefcase } from "lucide-react";
import { getCareers } from "./data";

export default async function CareersLayout({ children }: LayoutProps<"/careers">) {
  const { companyName } = await getCareers();
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-4">
          <Link href="/careers" className="flex items-center gap-2.5 font-semibold text-slate-900">
            <span className="flex size-8 items-center justify-center rounded-lg bg-linear-to-br from-indigo-500 to-violet-500 text-on-accent">
              <Briefcase className="size-4" aria-hidden />
            </span>
            {companyName ? `Careers at ${companyName}` : "Careers"}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-8 sm:py-12">{children}</main>
      <footer className="mx-auto max-w-4xl px-5 pb-10 text-xs text-slate-400">
        Applications are stored securely and used only for recruitment. You can ask for your data to be removed at any time.
      </footer>
    </div>
  );
}
