import { useEffect, useRef, useState, type FormEvent } from "react";
import { nyeAdmissionCopy } from "@/shared/holiday-events";

export default function HolidayAdmission() {
  const [status, setStatus] = useState<"open" | "full" | "closed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [mailStatus, setMailStatus] = useState("");
  const requestKey = useRef<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/rsvps?action=nye", { cache: "no-store" })
      .then((res) => { if (!res.ok) throw new Error(); return res.json(); })
      .then(data => {
        if (active) setStatus(data?.guestListState === "open" || data?.guestListState === "full" ? data.guestListState : "closed");
      })
      .catch(() => { if (active) setStatus("closed"); });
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
        setStatus(data.state);
      }
      if (!response.ok || typeof data?.confirmationCode !== "string") throw new Error(data?.error || "Unable to join right now.");
      setCode(data.confirmationCode);
      setMailStatus((data.guestEmail === "accepted" || data.guestEmail === "accepted_unrecorded") ? "Your confirmation email was sent. Check your inbox or spam folder." : "Your reservation is confirmed. Save the code below even if your email takes longer.");
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Unable to join right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="New Year’s Eve admission" className="mb-8">
      <div id="guest-list" tabIndex={-1} className="scroll-mt-28 border border-white/30 bg-black/80 p-5">
        <h2 className="font-heading text-xl text-white">Reserve your spot</h2>
        <p className="my-3 text-sm text-gray-300">One spot per confirmed RSVP. {nyeAdmissionCopy}. No payment is taken online.</p>
        {status === "open" && !code && <p className="mb-3 text-sm text-gray-300">Online reservations close December 31 at 6 p.m. Jamaica time, or once all spots are taken.</p>}
        {code ? <div role="status" className="space-y-2 text-sm text-white">
          <p className="font-heading">Your spot is reserved for one person. {nyeAdmissionCopy}.</p>
          {mailStatus && <p>{mailStatus}</p>}
          <p>Save this confirmation code for the door:</p>
          <code className="block break-all">{code}</code>
        </div>
          : status === "open" ? (
            <form className="space-y-3" onSubmit={submit}>
              <label className="block text-sm text-white">Name
                <input required autoComplete="name" name="name" minLength={2} maxLength={100} className="mt-1 block w-full border border-white/30 bg-black p-2" />
              </label>
              <label className="block text-sm text-white">Email
                <input required autoComplete="email" name="email" type="email" maxLength={254} className="mt-1 block w-full border border-white/30 bg-black p-2" />
              </label>
              {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
              <button type="submit" disabled={busy} className="press-button">{busy ? "Submitting…" : "Reserve my spot"}</button>
            </form>
          ) : <p className="text-sm text-gray-300">{status === "full" ? "The RSVP list is full." : status ? "The RSVP list is not open." : "Checking guest-list availability…"}</p>}
      </div>
    </section>
  );
}
