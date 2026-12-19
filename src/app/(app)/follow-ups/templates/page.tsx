import type { Metadata } from "next";
import { FileText, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requirePageRole } from "@/lib/auth";
import { Badge, Card, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { TemplateForm } from "./template-form";
import { archiveTemplate } from "../actions";

export const metadata: Metadata = { title: "Message templates" };

const PURPOSE = { first_contact: "First contact", follow_up: "Follow-up", interview: "Interview", other: "Other" } as Record<string, string>;

export default async function TemplatesPage() {
  await requirePageRole("owner", "recruiter");
  const supabase = await createClient();
  const { data } = await supabase.from("message_templates").select("id, name, purpose, channel, subject, body").eq("is_active", true).order("name");
  const rows = data ?? [];
  return (
    <>
      <PageHeader
        back={{ href: "/follow-ups", label: "Follow-ups" }}
        title="Message templates"
        description="Approved wording for first contact, follow-ups and interviews. A template fills in the candidate and role; you still review each message before it is sent."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          {rows.map((t) => (
            <Card
              key={t.id}
              title={t.name}
              icon={FileText}
              actions={
                <div className="flex items-center gap-2">
                  <Badge tone="indigo">{PURPOSE[t.purpose] ?? t.purpose}</Badge>
                  <Badge>{t.channel}</Badge>
                </div>
              }
            >
              <details>
                <summary className="cursor-pointer text-sm text-indigo-700">Edit</summary>
                <div className="mt-3">
                  <TemplateForm template={t} />
                  <form action={archiveTemplate.bind(null, t.id)} className="mt-2">
                    <SubmitButton className="btn-ghost text-xs text-red-700" pendingText="…">Remove template</SubmitButton>
                  </form>
                </div>
              </details>
              <p className="mt-2 line-clamp-4 text-sm whitespace-pre-wrap text-slate-600">{t.body}</p>
            </Card>
          ))}
        </div>
        <Card title="New template" icon={Plus} className="h-fit">
          <TemplateForm />
        </Card>
      </div>
    </>
  );
}
