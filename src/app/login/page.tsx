import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  inactive: "Your account has been deactivated. Contact the Owner.",
  "no-profile": "Your account has no profile yet. Contact the Owner.",
  confirm: "That confirmation link is invalid or has expired.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-[#0b0f1c] p-12 text-[#ffffff] lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(700px_380px_at_0%_0%,rgb(99_102_241/0.5),transparent_70%),radial-gradient(600px_360px_at_100%_100%,rgb(217_70_239/0.35),transparent_70%)]" />
        <div className="relative flex items-center gap-2.5">
          <span className="flex size-10 items-center justify-center rounded-xl bg-linear-to-br from-[#6366f1] via-[#8b5cf6] to-[#d946ef] font-bold">H</span>
          <span className="text-lg font-semibold">Hiring Dashboard</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight">Every vacancy, candidate and next step in one place.</h2>
          <p className="mt-3 text-[#c7cfe0]">Pipelines, a searchable talent pool with private resume storage, daily tasks and a full audit trail.</p>
        </div>
        <p className="relative text-xs text-[#8b93a7]">Access is controlled by role. Every change is recorded.</p>
      </section>
      <section className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm animate-fade-up">
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <span className="flex size-9 items-center justify-center rounded-xl bg-linear-to-br from-[#6366f1] via-[#8b5cf6] to-[#d946ef] text-sm font-bold text-on-accent">H</span>
            <span className="text-lg font-semibold text-slate-900">Hiring Dashboard</span>
          </div>
          <LoginForm next={next} initialError={error} />
        </div>
      </section>
    </main>
  );
}
