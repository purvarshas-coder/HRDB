import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-xl font-semibold">Not found</h1>
      <p className="mt-1 text-sm text-slate-600">It may have been deleted, or you may not have access to it.</p>
      <Link href="/" className="link mt-4 inline-block text-sm">Back to overview</Link>
    </div>
  );
}
