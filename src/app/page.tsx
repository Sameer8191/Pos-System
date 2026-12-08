export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 text-zinc-900">
      <section className="max-w-xl rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold">POS System</h1>
        <p className="mt-3 text-zinc-600">
          The backend is under development. Use the authenticated API for store,
          catalog, customer, sale, and stock operations.
        </p>
        <a className="mt-5 inline-block font-medium underline" href="/api/health">
          Check API health
        </a>
      </section>
    </main>
  );
}
