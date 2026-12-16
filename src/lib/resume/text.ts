import "server-only";

export type FileKind = "pdf" | "docx" | "text" | "rtf" | "image" | "unsupported";

export function fileKind(fileName: string, mime: string | null): FileKind {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || ext === "docx") return "docx";
  if (mime === "text/plain" || ext === "txt") return "text";
  if (mime === "application/rtf" || mime === "text/rtf" || ext === "rtf") return "rtf";
  if (mime === "image/png" || mime === "image/jpeg" || ["png", "jpg", "jpeg"].includes(ext)) return "image";
  return "unsupported"; // e.g. old .doc files
}

/** Very small RTF to text conversion: good enough for search and AI input. */
function rtfToText(rtf: string) {
  return rtf
    .replace(/\\par[d]?/g, "\n")
    .replace(/\\'[0-9a-f]{2}/gi, " ")
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Plain text of a resume file, or null when the format has no text layer we can read. */
export async function extractText(kind: FileKind, bytes: Uint8Array): Promise<string | null> {
  try {
    if (kind === "pdf") {
      const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await pdfText(pdf, { mergePages: true });
      return text.trim() || null;
    }
    if (kind === "docx") {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      return value.trim() || null;
    }
    if (kind === "text") return new TextDecoder().decode(bytes).trim() || null;
    if (kind === "rtf") return rtfToText(new TextDecoder().decode(bytes)) || null;
  } catch {
    return null;
  }
  return null;
}

/** Contact details that can be read without AI. */
export function findContacts(text: string) {
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase() ?? null;
  const phone = text.match(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}/)?.[0]?.trim() ?? null;
  const digits = phone?.replace(/\D/g, "") ?? "";
  // A resume usually starts with the person's name: 2-4 words of letters on the first line.
  const first = text.split(/\n/).map((l) => l.trim()).find(Boolean) ?? "";
  const name = /^[A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){1,3}$/.test(first) && first.length <= 60 ? first : null;
  return { email, phone: digits.length >= 10 && digits.length <= 13 ? phone : null, name };
}
