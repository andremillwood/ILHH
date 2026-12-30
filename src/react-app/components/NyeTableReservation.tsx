import { useEffect, useState } from "react";
import { CheckCircle2, Mail, RefreshCw, Users } from "lucide-react";

type Booking = {revision:number;partySize:number;confirmedAt:string;emailStatus:"accepted"|"pending"|"review"};
type State = {booking:Booking|null;closed:boolean};

export default function NyeTableReservation({authHeader,guestId,guestName}:{authHeader:string;guestId:string;guestName:string}) {
  const [state,setState]=useState<State|null>(null);
  const [party,setParty]=useState("");
  const [available,setAvailable]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [refresh,setRefresh]=useState(0);
  const [notice,setNotice]=useState("");
  const url="/api/admin?resource=nye_table_reservations";

  useEffect(()=>{
    let active=true;
    const abort=new AbortController();
    setState(null);setBusy(true);setError("");setNotice("");setAvailable(false);setParty("");
    fetch(url,{method:"POST",headers:{Authorization:authHeader,"Content-Type":"application/json"},body:JSON.stringify({action:"status",guestId}),cache:"no-store",signal:abort.signal})
      .then(async r=>{if(!r.ok) throw Error("Could not verify table status.");return r.json() as Promise<State>})
      .then(data=>{if(active){setState(data);setParty(data.booking?String(data.booking.partySize):"");}})
      .catch(()=>{if(active)setError("Could not verify table status. Refresh before confirming.");})
      .finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;abort.abort();};
  },[authHeader,guestId,refresh]);

  async function submit(action:"confirm"|"retry") {
    if(!state||busy||state.closed) return;
    const size=action==="retry"?state.booking?.partySize:Number(party);
    if(!Number.isInteger(size)||!size||size<1||size>100||(action==="confirm"&&!available)) return;
    setBusy(true);setError("");setNotice("");
    try{
      const response=await fetch(url,{method:"POST",headers:{Authorization:authHeader,"Content-Type":"application/json"},
        body:JSON.stringify({action,guestId,partySize:size,expectedRevision:state.booking?.revision||0,...(action==="confirm"?{availabilityConfirmed:true}:{})}),cache:"no-store"});
      const data=await response.json();
      if(!response.ok) {
        setError(data.error||"The change could not be confirmed. Refresh before retrying.");
        setState(null);return;
      }
      if(!data.booking) throw Error("Confirmation state unavailable.");
      setState({...state,booking:data.booking});setParty(String(data.booking.partySize));setAvailable(false);
      setNotice(data.booking.emailStatus==="accepted"?"Table confirmed. The email provider accepted the confirmation.":"Table confirmed. Email acceptance is not yet verified.");
    }catch{setError("Could not verify the result. Refresh the table status before retrying.");setState(null)}
    finally{setBusy(false);}
  }

  const booking=state?.booking;
  const pending=booking&&booking.emailStatus!=="accepted";
  const size=Number(party);
  const valid=Number.isInteger(size)&&size>=1&&size<=100;
  return <div className="mt-3 rounded border border-white/20 bg-black p-4" aria-label={"Table reservation for "+guestName}>
    <div className="mb-3 flex items-center gap-2 font-heading text-base text-amber-200"><Users size={18} aria-hidden="true"/>Table reservation</div>
    {error && <p role="alert" className="mb-3 text-sm text-amber-200">{error}</p>}
    {busy&&!state?<p role="status" className="text-sm text-gray-300">Checking table status…</p>
      :!state?<button type="button" disabled={busy} onClick={()=>setRefresh(v=>v+1)} className="min-h-11 rounded border border-white/30 px-3 text-sm text-white"><RefreshCw size={16} className="mr-2 inline" aria-hidden="true"/>Refresh status</button>
      :<>
        {booking ? <div className="mb-3 space-y-1 text-sm">
          <p className="font-bold text-emerald-300"><CheckCircle2 size={16} aria-hidden="true" className="mr-1 inline"/>Confirmed table for {booking.partySize} {booking.partySize===1?"person":"people"}</p>
          <p className={booking.emailStatus==="accepted"?"text-gray-200":"text-amber-200"}><Mail size={16} aria-hidden="true" className="mr-1 inline"/>{booking.emailStatus==="accepted"?"Confirmation email accepted by provider":booking.emailStatus==="pending"?"Email pending or not verified":"Email needs manual review"}</p>
        </div>:<p className="mb-3 text-sm text-gray-300">No table confirmed yet.</p>}
        {state.closed?<p className="text-sm text-amber-200">Table confirmation is closed.</p>:pending?
          booking.emailStatus==="pending"?<button type="button" disabled={busy} onClick={()=>void submit("retry")} className="min-h-11 rounded border border-amber-300 px-4 py-2 font-bold text-amber-200">{busy?"Checking…":"Retry confirmation email"}</button>
          :<p className="text-sm text-gray-300">Verify the provider's sending history before any further email. Do not resend blindly.</p>
        :<form onSubmit={e=>{e.preventDefault();void submit("confirm");}} className="space-y-3">
          <label htmlFor={"party-"+guestId} className="block text-sm font-bold text-white">Party size (total people, including guest)</label>
          <input id={"party-"+guestId} type="number" min="1" max="100" step="1" required inputMode="numeric" value={party} disabled={busy}
            onChange={e=>{setParty(e.target.value);setAvailable(false);}} className="min-h-11 w-full max-w-48 rounded border border-white/30 bg-black px-3 text-white"/>
          <label className="flex min-h-11 items-start gap-3 text-sm text-gray-200">
            <input type="checkbox" checked={available} disabled={busy} className="mt-1 h-5 w-5 shrink-0" onChange={e=>setAvailable(e.target.checked)}/>
            <span>I verified that the venue has a table available for this party. Confirming will email only this RSVP guest.</span>
          </label>
          <button type="submit" disabled={busy||!valid||!available||booking?.partySize===size} className="min-h-11 rounded bg-amber-300 px-4 py-2 font-bold text-black disabled:opacity-40">
            {busy?"Saving…":booking?"Update party size & email guest":"Confirm table & email guest"}
          </button>
        </form>}
        <p className="mt-3 text-xs text-gray-400">Table reservation only. Does not record payment or create admission for extra guests.</p>
      </>}
    {notice&&<p role="status" className="mt-3 text-sm text-emerald-200">{notice}</p>}
  </div>;
}
