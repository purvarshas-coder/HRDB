import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Opens a stored document through a short-lived signed URL. Row level
// security decides whether the signed-in user may see it.
export async function GET(request: NextRequest, { params }: RouteContext<"/documents/[id]">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("documents")
    .select("storage_bucket, storage_path, file_name")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return new NextResponse("Not found", { status: 404 });

  const download = request.nextUrl.searchParams.get("download") === "1";
  const { data, error } = await supabase.storage
    .from(doc.storage_bucket)
    .createSignedUrl(doc.storage_path, 60, download ? { download: doc.file_name } : undefined);
  if (error || !data) return new NextResponse("Could not open file", { status: 500 });
  return NextResponse.redirect(data.signedUrl);
}
