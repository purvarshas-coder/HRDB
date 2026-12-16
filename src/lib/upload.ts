import { createClient } from "@/lib/supabase/client";
import { DOCUMENT_BUCKET, MAX_UPLOAD_BYTES } from "@/lib/constants";
import { recordDocument } from "@/app/(app)/candidates/actions";

/**
 * Uploads a file straight from the browser to private Supabase Storage
 * (storage policies decide who may upload), then records it on the candidate.
 * Going direct avoids server request-size limits on Vercel.
 */
export async function uploadCandidateDocument(
  candidateId: string,
  file: File,
  opts: { kind?: string; source?: string } = {},
): Promise<{ error?: string; id?: string }> {
  if (file.size > MAX_UPLOAD_BYTES) return { error: "File is larger than 10 MB." };
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-120);
  const path = `${candidateId}/${crypto.randomUUID()}-${safeName}`;

  const supabase = createClient();
  const { error } = await supabase.storage
    .from(DOCUMENT_BUCKET)
    .upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (error) return { error: `Upload failed: ${error.message}` };

  return recordDocument({
    candidateId,
    storagePath: path,
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    kind: opts.kind,
    source: opts.source,
  });
}
