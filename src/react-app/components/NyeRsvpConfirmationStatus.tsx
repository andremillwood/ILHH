import { useState } from "react";
type Status = {total:number;accepted:number|null;pending:number;review:number;receiptTracking?:boolean};
export default function NyeRsvpConfirmationStatus({authHeader}:{authHeader:string}) {
  const [status,setStatus]=useState<Status|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const url="/api/admin?resource=nye_rsvp_confirmations";
  async function refresh(retry=false) {
    setBusy(true);setError("");
    try {
      if(retry) {
        const result=await fetch(url,{method:"POST",headers:{Authorization:authHeader,"Content-Type":"application/json"},body:JSON.stringify({confirm:true}),cache:"no-store"});
        if(!result.ok) throw Error("Retry could not be confirmed. Refresh before trying again.");
      }
      const response=await fetch(url,{headers:{Authorization:authHeader},cache:"no-store"});
      if(!response.ok) throw Error("Confirmation status unavailable.");
      const data=await response.json();
      if(![data.total,data.pending,data.review].every(Number.isInteger) || (data.receiptTracking!==false && !Number.isInteger(data.accepted))) throw Error("Confirmation status unavailable.");
      setStatus(data);
    } catch(err){setError(err instanceof Error?err.message:"Confirmation status unavailable.");}
    finally{setBusy(false);}
  }
  return <section className="mb-6 rounded-lg border border-white/20 bg-black/40 p-4" aria-label="NYE automatic confirmation email">
    <h3 className="font-heading text-amber-200">Automatic RSVP confirmations</h3>
    <p className="text-sm text-gray-300">New reservations only. Earlier guests received the event update separately.</p>
    {status&&status.receiptTracking!==false&&<p role="status" className="my-2 text-sm">{status.accepted} of {status.total} provider accepted · {status.pending} pending · {status.review} need review</p>}
    {status&&status.receiptTracking===false&&<p role="status" className="my-2 text-sm text-amber-200">Receipt tracking unavailable · {status.total} new reservations. Individual sends still use duplicate protection for recent reservations; provider acceptance totals cannot be verified here.</p>}
    {error&&<p role="alert" className="text-amber-200">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy} className="min-h-11 rounded border border-white/30 px-4 py-2" onClick={()=>void refresh()}>Check email status</button>
      {status&&status.receiptTracking!==false&&status.pending>0&&<button type="button" disabled={busy} className="min-h-11 rounded bg-amber-300 px-4 py-2 font-bold text-black" onClick={()=>void refresh(true)}>Retry up to 5 pending emails</button>}
    </div>
  </section>;
}
