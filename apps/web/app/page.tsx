import Link from 'next/link';

// Phase 2 scaffold only — real role-based dashboards land in Phase 5
// (docs/ARCHITECTURE.md roadmap).
export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8">
      <h1 className="text-2xl font-semibold">ERD Task</h1>
      <p className="text-gray-600">Foundation scaffold — Phase 2.</p>
      <Link href="/login" className="rounded bg-gray-900 px-4 py-2 text-white hover:bg-gray-700">
        Go to login
      </Link>
    </main>
  );
}
