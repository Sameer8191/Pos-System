"use client";

import { useEffect, useState, type FormEvent } from "react";

export default function AcceptInvitationPage() {
  const [token, setToken] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token") ?? "");
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");
    if (!token) {
      setMessage("This invitation link is missing its token. Ask the store owner to send a new invitation.");
      return;
    }
    if (password !== confirmPassword) {
      setMessage("The passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, name, password }),
      });
      const result = await response.json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(result?.message ?? "Could not accept the invitation.");
      setComplete(true);
      setMessage("Your account is ready. You can now sign in.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not accept the invitation.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md items-center px-6 py-12">
      <section className="w-full rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-950">Accept your invitation</h1>
        <p className="mt-2 text-sm text-slate-600">Create your account to join the store team.</p>
        {complete ? (
          <p role="status" className="mt-6 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={submit}>
            <label className="block text-sm font-medium text-slate-700">
              Your name
              <input required minLength={2} maxLength={50} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-950" />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Password
              <input required minLength={8} maxLength={72} autoComplete="new-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-950" />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Confirm password
              <input required minLength={8} maxLength={72} autoComplete="new-password" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-950" />
            </label>
            {message && <p role="alert" className="text-sm text-rose-700">{message}</p>}
            <button disabled={busy || !token} type="submit" className="w-full rounded-lg bg-slate-950 px-4 py-2.5 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">
              {busy ? "Creating account…" : "Accept invitation"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
