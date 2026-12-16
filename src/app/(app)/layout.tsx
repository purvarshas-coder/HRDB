import { Sidebar } from "@/components/sidebar";
import { getCurrentProfile } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/constants";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await getCurrentProfile();

  return (
    <div className="min-h-screen">
      <Sidebar name={profile.full_name ?? profile.email ?? "Signed in"} roleLabel={ROLE_LABELS[profile.role]} />
      <main className="lg:pl-64">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
      </main>
    </div>
  );
}
