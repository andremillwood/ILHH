import { useEffect, useRef, useState, type FormEvent } from "react";
import { newYearsEve } from "@/shared/holiday-events";

export default function HolidayAdmission() {
  const [status, setStatus] = useState<{ guestListState: "open" | "full" | "closed"; checkoutUrl: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const requestKey = useRef<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/rsvps?action=nye", { cache: "no-store" })
      .then((res) => { if (!res.ok) throw new Error(); return res.json(); })
      .then(data => {
        if (active) setStatus({
          guestListState: data?.guestListState === "open" || data?.guestListState === "full" ? data.guestListState : "closed",
          checkoutUrl: typeof data?.checkoutUrl === "string" && data.checkoutUrl.startsWith("https://") ? data.checkoutUrl : null,
        });
      })
      .catch(() => { if (active) setStatus({ guestListState: "closed", checkoutUrl: null }); });
    return () => { active = false; };
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      requestKey.current ||= crypto.randomUUID();
      const response = await fetch("/api/rsvps?action=nye", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.get("name"), email: form.get("email"), requestKey: requestKey.current }),
      });
      const data = await response.json();
      if (data?.state === "closed" || data?.state === "full") {
        setStatus(prev => ({ guestListState: data.state, checkoutUrl: prev?.checkoutUrl ?? null }));
      }
      if (!response.ok || typeof data?.confirmationCode !== "string") throw new Error(data?.error || "Unable to join right now.");
      setCode(data.confirmationCode);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Unable to join right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="New Year’s Eve admission" className="mb-8 grid gap-4 sm:grid-cols-2">
      <div id="presold" tabIndex={-1} className="scroll-mt-28 border border-white/30 bg-black/80 p-5">
        <h2 className="font-heading text-xl text-white">Presold tickets</h2>
        <p className="mt-2 text-white">J${newYearsEve.presold.toLocaleString("en-JM")} presold · J${newYearsEve.gate.toLocaleString("en-JM")} at the gate</p>
        <p className="my-3 text-sm text-gray-300">Presold tickets are paid admission and are separate from the free RSVP list.</p>
        {status?.checkoutUrl
          ? <a className="press-button inline-block" href={status.checkoutUrl}>Buy presold tickets</a>
          : <p className="text-sm text-gray-300">{status ? "Presold checkout is not open." : "Checking ticket availability…"}</p>}
      </div>
      <div id="guest-list" tabIndex={-1} className="scroll-mt-28 border border-white/30 bg-black/80 p-5">
        <h2 className="font-heading text-xl text-white">Limited RSVP guest list</h2>
        <p className="my-3 text-sm text-gray-300">A confirmed RSVP spot grants free entry for one person. Spots are limited and separate from paid tickets.</p>
        {code ? <div role="status" className="space-y-2 text-sm text-white">
          <p className="font-heading">You’re on the list. Your confirmed spot includes free entry for one.</p>
          <p>Save this confirmation code for the door:</p>
          <code className="block break-all">{code}</code>
        </div>
          : status?.guestListState === "open" ? (
            <form className="space-y-3" onSubmit={submit}>
              <label className="block text-sm text-white">Name
                <input required autoComplete="name" name="name" minLength={2} maxLength={100} className="mt-1 block w-full border border-white/30 bg-black p-2" />
              </label>
              <label className="block text-sm text-white">Email
                <input required autoComplete="email" name="email" type="email" maxLength={254} className="mt-1 block w-full border border-white/30 bg-black p-2" />
              </label>
              {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
              <button type="submit" disabled={busy} className="press-button">{busy ? "Submitting…" : "Request free RSVP"}</button>
            </form>
          ) : <p className="text-sm text-gray-300">{status?.guestListState === "full" ? "The RSVP list is full. This does not affect paid ticket availability." : status ? "The RSVP list is not open." : "Checking guest-list availability…"}</p>}
      </div>
    </section>
  );
}
