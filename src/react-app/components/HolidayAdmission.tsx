import { useEffect, useRef, useState, type FormEvent } from "react";
import { nyeAdmissionCopy, MAX_NYE_PARTY_SIZE } from "@/shared/holiday-events";
import NyePaidPriority from "@/react-app/components/NyePaidPriority";

export default function HolidayAdmission() {
  const [status, setStatus] = useState<"open" | "full" | "closed" | null>(null);
  const [maxPartySize,setMaxPartySize]=useState(1);
  const [partySize,setPartySize]=useState(1);
  const [confirmedParty,setConfirmedParty]=useState(1);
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
        if (active) {setStatus(data?.guestListState === "open" || data?.guestListState === "full" ? data.guestListState : "closed"); setMaxPartySize(Number.isInteger(data?.maxPartySize) ? Math.max(1,Math.min(MAX_NYE_PARTY_SIZE,data.maxPartySize)) : 1);}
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
        body: JSON.stringify({ name: form.get("name"), email: form.get("email"), requestKey: requestKey.current, partySize }),
      });
      const data = await response.json();
      if (data?.state === "closed" || data?.state === "full") {
        setStatus(data.state);
      }
      if (!response.ok || typeof data?.confirmationCode !== "string") throw new Error(data?.error || "Unable to join right now.");
      setConfirmedParty(Number.isInteger(data.partySize) && data.partySize >= 1 && data.partySize <= MAX_NYE_PARTY_SIZE ? data.partySize : 1);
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
        <p className="my-3 text-sm text-gray-300">Reserve for yourself and up to five additional guests, subject to availability. {nyeAdmissionCopy}. No payment is taken online.</p>
        {status === "open" && !code && <p className="mb-3 text-sm text-gray-300">Complimentary online RSVPs close December 31 at 5 p.m. Jamaica time, or sooner if the reservation or guest limit is reached. Paid-priority reservations reopen subject to availability; existing paid-priority confirmations remain valid.</p>}
        {code ? <div role="status" className="space-y-2 text-sm text-white">
          <p className="font-heading">{confirmedParty === 1 ? "Your spot is reserved for one person." : `Your party of ${confirmedParty} is confirmed. Arrive together with this code.`} {nyeAdmissionCopy}.</p>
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
              <label className="block text-sm text-white">Additional guests
                <select name="partySize" value={partySize} disabled={busy} onChange={e=>setPartySize(Number(e.target.value))} className="mt-1 block min-h-11 w-full border border-white/30 bg-black p-2">
                  {Array.from({length:maxPartySize},(_,i)=><option key={i+1} value={i+1}>{i===0?"Just me":`+${i} guest${i===1?"":"s"} (${i+1} total)`}</option>)}
                </select>
              </label>
              <p className="text-sm text-gray-300">One code for your party. Please arrive together; free entry before 10 p.m. applies to each confirmed guest. This does not reserve a table.</p>
              {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
              <button type="submit" disabled={busy} className="press-button">{busy ? "Submitting…" : partySize===1?"Reserve my spot":`Reserve ${partySize} spots`}</button>
            </form>
          ) : <><p className="text-sm text-gray-300">{status === "full" ? "The complimentary RSVP list is full." : status ? "The complimentary RSVP list is closed." : "Checking guest-list availability…"}</p>{status&&<NyePaidPriority/>}</>}
      </div>
    </section>
  );
}
