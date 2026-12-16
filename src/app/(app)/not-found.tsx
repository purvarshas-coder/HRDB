import Link from "next/link";
import { SearchX } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center py-20 text-center">
      <span className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
        <SearchX className="size-6" aria-hidden />
      </span>
      <h1 className="text-xl font-semibold text-slate-900">Not found</h1>
      <p className="mt-1 text-sm text-slate-500">It may have been deleted, or you may not have access to it.</p>
      <Link href="/" className="btn-primary mt-5">Back to overview</Link>
    </div>
  );
}
