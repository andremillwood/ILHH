import { useCallback,useEffect,useRef,useState,type FormEvent } from "react";
type State="open"|"full"|"closed"|"waiting";
type Request={name:string;email:string;partySize:number;requestKey:string};
const endpoint="/api/rsvps?action=nye_paid";
const classInput="mt-1 block min-h-11 w-full border border-white/30 bg-black p-2";
export default function NyePaidPriority(){
 const [status,setStatus]=useState<State|null>(null),[maxParty,setMaxParty]=useState(1),[party,setParty]=useState(1),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [receipt,setReceipt]=useState<{code:string;party:number;amount:number}|null>(null),[pending,setPending]=useState<Request|null>(null);
 const lock=useRef(false);
 const refresh=useCallback(async()=>{try{
  const r=await fetch(endpoint,{cache:"no-store"});const d=await r.json();
  if(!r.ok||!["open","full","closed","waiting"].includes(d.state))throw Error();
  setStatus(d.state);const n=Number.isInteger(d.maxPartySize)?Math.max(1,Math.min(6,d.maxPartySize)):1;setMaxParty(n);setParty(p=>Math.min(p,n));
 }catch{setStatus("closed");}},[]);
 useEffect(()=>{void refresh();},[refresh]);
 async function submit(e?:FormEvent<HTMLFormElement>){
  if(lock.current)return;e?.preventDefault();
  let body=pending;
  if(!body&&e){const f=new FormData(e.currentTarget);body={name:String(f.get("paidName")||"").trim(),email:String(f.get("paidEmail")||"").trim(),partySize:party,requestKey:crypto.randomUUID()};}
  if(!body)return;
  lock.current=true;setBusy(true);setError("");setPending(body);
  try{
   const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"});
   const d=await r.json();
   if(!r.ok){if(r.status<500){setPending(null);if(["closed","waiting","full"].includes(d.state))setStatus(d.state);else void refresh();}throw Error(d.error||"Unable to confirm your reservation.");}
   if(d.outcome!=="reserved_unpaid"||typeof d.confirmationCode!=="string"||d.partySize!==body.partySize||d.amountDueJmd!==2000*body.partySize)throw Error("Reservation result is uncertain. Retry the exact request.");
   setReceipt({code:d.confirmationCode,party:d.partySize,amount:d.amountDueJmd});setPending(null);
  }catch(e){setError(e instanceof Error?e.message:"Could not verify reservation. Retry the same request.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <section aria-label="Paid priority entry" className="mt-4 border-t border-amber-300/30 pt-4 space-y-3">
  <h3 className="font-heading text-xl text-amber-200">J$2,000 priority entry</h3>
  <p className="text-sm text-gray-300">Reserve a place at J$2,000 per person, payable at the gate. Priority entry until 11:59 p.m. Jamaica time, subject to venue capacity. Entry is limited and not guaranteed. No online payment; no complimentary entry.</p>
  {receipt?<div role="status" className="rounded border border-amber-300/40 p-3 space-y-2 text-sm"><p className="font-bold text-amber-200">Priority RSVP reserved, unpaid</p><p>{receipt.party} {receipt.party===1?"person":"people"} · J${receipt.amount.toLocaleString("en-JM")} payable at the gate. Arrive together before 11:59 p.m. for priority, subject to venue capacity.</p><p>Save or screenshot this booking confirmation and code for the gate. No confirmation email is sent.</p><code className="block break-all">{receipt.code}</code></div>
  :status==="open"||pending?<form className="space-y-3" onSubmit={submit}>
   <label className="block text-sm">Name<input name="paidName" required autoComplete="name" minLength={2} maxLength={100} className={classInput} disabled={busy||!!pending} defaultValue={pending?.name}/></label>
   <label className="block text-sm">Email<input name="paidEmail" required autoComplete="email" type="email" maxLength={254} className={classInput} disabled={busy||!!pending} defaultValue={pending?.email}/></label>
   <label className="block text-sm">Additional guests<select value={party} disabled={busy||!!pending} onChange={e=>setParty(Number(e.target.value))} className={classInput}>{Array.from({length:maxParty},(_,i)=><option key={i+1} value={i+1}>{i===0?"Just me":`+${i} guest${i===1?"":"s"} (${i+1} total)`}</option>)}</select></label>
   <p className="text-sm">Amount due at the gate: <strong>J${(2000*(pending?.partySize??party)).toLocaleString("en-JM")}</strong></p>
   {error&&<p role="alert" className="text-sm text-amber-200">{error}</p>}
   {pending?<button type="button" className="press-button" disabled={busy} onClick={()=>void submit()}>{busy?"Checking…":"Retry same reservation"}</button>:<button type="submit" disabled={busy} className="press-button">{busy?"Submitting…":"Reserve priority entry (pay at gate)"}</button>}
  </form>:<p role="status" className="text-sm text-gray-300">{status==="full"?"Paid priority allocation is full. Walk-in admission is subject to venue capacity.":status==="waiting"?"Complimentary registration has reopened. Refresh the page for the complimentary form.":status==="closed"?"Paid priority reservations are closed. Gate admission is subject to available venue capacity.":"Checking paid priority availability…"}</p>}
 </section>;
}
