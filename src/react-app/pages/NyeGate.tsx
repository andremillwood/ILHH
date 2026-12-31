import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowLeft, CheckCircle2, DoorOpen, Search, Users, Wallet, RefreshCw, Download } from "lucide-react";
import { useAuth, useAuthHeader } from "@/lib/AuthContext";

type Guest={id:string;name:string;partySize:number;admitted:number};
type Summary={admitted:number;complimentary:number;paid:number;total_jmd:number;cash_jmd:number;card_jmd:number;transfer_jmd:number;other_jmd:number;opt_ins:number;gate_open:boolean;complimentary_open:boolean};
type Recent={request_id:string;guest_id:string|null;headcount:number;admission_kind:string;amount_jmd:number;payment_method:string|null;recorded_at:string;paid_priority?:boolean};
type GateState={summary:Summary;recent:Recent[];bookedPeople:number;canExport:boolean;paidPriority?:{reservedPeople:number;reservations:number;priorityOpen:boolean}};
type Entry={requestId:string;guestId:string|null;paidReservationId?:string;headcount:number;expectedAmount:number;paymentMethod:"cash"|"card"|"transfer"|"other"|null;optIn:boolean;email?:string};
type Receipt={id:string;headcount:number;kind:string;amountJmd:number};
const jmd=(n:number)=>"J$"+n.toLocaleString("en-JM");
const api="/api/admin?resource=nye_gate";
const primary="min-h-12 rounded-lg bg-amber-300 px-4 py-3 text-sm font-bold text-black disabled:opacity-40";
const secondary="min-h-11 rounded-lg border border-white/20 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40";
const input="min-h-12 w-full rounded-lg border border-white/20 bg-black px-3 py-2 text-white placeholder:text-zinc-500 focus:border-amber-300 focus:outline-none";

export default function NyeGate(){
  const {user,loading,signInWithGoogle,signOut}=useAuth();const auth=useAuthHeader();
  const [gate,setGate]=useState<GateState|null>(null); const [denied,setDenied]=useState(false);
  const [error,setError]=useState("");const [mode,setMode]=useState<"rsvp"|"paid"|"reserved">("rsvp");
  const [query,setQuery]=useState("");const [guests,setGuests]=useState<Guest[]|null>(null);
  const [searching,setSearching]=useState(false);const [selected,setSelected]=useState<Guest|null>(null);
  const [people,setPeople]=useState(1);const [pay,setPay]=useState<Entry["paymentMethod"]>("cash");
  const [received,setReceived]=useState(false);const [optIn,setOptIn]=useState(false);const [email,setEmail]=useState("");
  const [busy,setBusy]=useState(false);const [pending,setPending]=useState<Entry|null>(null);
  const [receipt,setReceipt]=useState<Receipt|null>(null);const searchSeq=useRef(0);const writeLock=useRef(false);
  const currentAuth=useRef(auth);currentAuth.current=auth;
  const headers=()=>({Authorization:auth||"","Content-Type":"application/json"});
  async function refresh(){
    if(!auth)return;
    const requestedAuth=auth;
    try{
      const r=await fetch(api,{headers:headers(),cache:"no-store"});
      if(currentAuth.current!==requestedAuth)return;
      if(r.status===401||r.status===403){setDenied(true);setGate(null);return;}
      const d=await r.json();if(currentAuth.current!==requestedAuth)return;
      if(!r.ok||!d.summary||!Array.isArray(d.recent)||typeof d.summary.gate_open!=="boolean")throw Error("Gate status unavailable. Refresh before recording.");
      setGate(d);setDenied(false);
    }catch(e){if(currentAuth.current===requestedAuth){setGate(null);setError(e instanceof Error?e.message:"Gate unavailable.");}}
  }
  useEffect(()=>{searchSeq.current++;setGate(null);setGuests(null);setSelected(null);setDenied(false);setReceipt(null);setPending(null);setEmail("");setOptIn(false);setError("");if(auth)void refresh();},[auth]);
  async function search(value:string){
    if(!auth||pending||value.trim().length<2)return;
    const id=++searchSeq.current;setSelected(null);setGuests(null);setReceipt(null);setSearching(true);setError("");
    try{
      const r=await fetch(api,{method:"POST",headers:headers(),body:JSON.stringify({action:mode==="reserved"?"search_paid":"search",query:value.trim()}),cache:"no-store"});
      const d=await r.json();if(id!==searchSeq.current)return;
      if(!r.ok||!Array.isArray(d.reservations))throw Error(d.error||"Search unavailable.");
      setGuests(d.reservations);
    }catch(e){if(id===searchSeq.current)setError(e instanceof Error?e.message:"Search failed.");}
    finally{if(id===searchSeq.current)setSearching(false);}
  }
  function resetForm(next:"rsvp"|"paid"|"reserved"){if(pending)return;searchSeq.current++;setMode(next);setSelected(null);setGuests(null);setSearching(false);setQuery("");setPeople(1);setOptIn(false);setEmail("");setReceived(false);setReceipt(null);setError("");}
  function select(g:Guest){setSelected(g);setPeople(Math.max(1,g.partySize-g.admitted));setReceived(false);setReceipt(null);setError("");}
  const max=mode!=="paid"?(selected?selected.partySize-selected.admitted:0):20;
  const amount=mode==="rsvp"&&gate?.summary.complimentary_open?0:people*2000;
  const formReady=mode==="paid"||Boolean(selected&&max>0);
  async function submit(entry?:Entry){
    if(!auth||writeLock.current||(!entry&&(!gate?.summary.gate_open||!formReady||people<1||people>max|| (amount>0&&!received))))return;
    if(!entry&&optIn&&!/^\S+@\S+\.\S+$/.test(email.trim())){setError("Enter the guest’s email or leave email updates unchecked.");return;}
    const body=entry||{requestId:crypto.randomUUID(),guestId:mode==="rsvp"?selected?.id||null:null,...(mode==="reserved"?{paidReservationId:selected?.id}:{}),headcount:people,expectedAmount:amount,paymentMethod:amount>0?pay:null,optIn,...(optIn?{email:email.trim()}: {})};
    writeLock.current=true;setPending(body);setBusy(true);setError("");setReceipt(null);
    try{
      const r=await fetch(api,{method:"POST",headers:headers(),body:JSON.stringify(body),cache:"no-store"});
      const d=await r.json();
      if(!r.ok){
        if([400,403,409].includes(r.status)){setPending(null);setReceived(false);void refresh();if(mode!=="paid"&&query.trim().length>=2)void search(query);}
        throw Error(d.error||"Entry status unknown. Retry the same request.");
      }
      if(!d.receipt||d.receipt.id!==body.requestId||d.receipt.headcount!==body.headcount||d.receipt.amountJmd!==body.expectedAmount)throw Error("Entry status unknown. Retry this exact request.");
      setPending(null);setSelected(null);setGuests(null);setQuery("");setPeople(1);setOptIn(false);setEmail("");setReceived(false);setReceipt(d.receipt);void refresh();
    }catch(e){setError(e instanceof Error?e.message:"Connection lost. Retry the same entry.");}
    finally{writeLock.current=false;setBusy(false);}
  }
  async function exportEmails(){
    try{
      const r=await fetch(api+"&action=emails",{headers:headers(),cache:"no-store"});const d=await r.json();
      if(!r.ok||!Array.isArray(d.subscribers))throw Error("Email list unavailable.");
      const cell=(v:unknown)=>'"'+String(v??"").replace(/^[=+\-@\t\r]/,"'$&").replace(/"/g,'""')+'"';
      const csv=["Email,Consented at,Consent version",...d.subscribers.map((s:{email:string;consented_at:string;consent_version:string})=>[s.email,s.consented_at,s.consent_version].map(cell).join(","))].join("\r\n");
      const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"})); const a=document.createElement("a");a.href=url;a.download="ilhh-nye-email-opt-ins.csv";a.click();URL.revokeObjectURL(url);
    }catch(e){setError(e instanceof Error?e.message:"Email export unavailable.");}
  }
  return <main className="min-h-screen bg-zinc-950 text-white pb-10">
    <div className="mx-auto max-w-5xl px-4 sm:px-6">
      <header className="flex items-center justify-between gap-3 border-b border-white/10 py-4">
        <div><p className="text-xs uppercase tracking-[.18em] font-bold text-amber-300">I Luv Hip Hop · Dec 31</p><h1 className="text-2xl sm:text-3xl font-bold">NYE Gate</h1></div>
        {user&&<button className={secondary} disabled={!!pending} onClick={()=>void signOut()}>Sign out</button>}
      </header>
      {loading?<p className="py-6" role="status">Checking access…</p>:!user?<section className="mt-6 rounded-xl border border-amber-300/25 p-5"><h2 className="text-xl font-bold mb-2">Staff sign-in</h2><p className="text-sm text-zinc-300 mb-4">Use the Google account authorized for NYE.</p><button className={primary} onClick={()=>{sessionStorage.setItem("ilhh:post-auth-event-admin","nye-gate");void signInWithGoogle().catch(()=>setError("Sign-in failed. Try again."));}}>Continue with Google</button></section>:denied?<p role="alert" className="py-6 text-rose-300">This account does not have NYE gate access.</p>:<>
        <div className="flex items-center justify-between gap-2 py-3">
          <span className={"inline-flex items-center gap-2 text-sm font-semibold "+(gate?.summary.gate_open?"text-emerald-300":"text-amber-200")}><span className={"size-2 rounded-full "+(gate?.summary.gate_open?"bg-emerald-400":"bg-amber-300")}/>{!gate?"Checking gate status…":gate.summary.gate_open?(gate.summary.complimentary_open?"Open · RSVP complimentary":"Open · J$2,000 entry"):"Gate closed · Opens 9 p.m. Dec 31"}</span>
          <button className={secondary+" inline-flex items-center gap-2"} onClick={()=>void refresh()} disabled={busy}><RefreshCw size={16}/>Refresh</button>
        </div>
        {gate&&<section aria-label="Gate totals" className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
          {[["Admitted",gate.summary.admitted],["Complimentary",gate.summary.complimentary],["Paid",gate.summary.paid],["Recorded revenue",jmd(gate.summary.total_jmd)]].map(([label,value])=><div key={label} className="rounded-xl border border-white/10 bg-white/[.04] p-3"><p className="text-xs text-zinc-400">{label}</p><p className="text-2xl font-bold tabular-nums">{value}</p></div>)}
        </section>}
        {receipt&&<div role="status" className="mb-3 flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-950 p-4"><CheckCircle2 className="text-emerald-300 shrink-0"/><div><p className="font-bold">{receipt.headcount} {receipt.headcount===1?"person":"people"} admitted</p><p className="text-sm text-emerald-200">{receipt.kind==="complimentary"?"Complimentary":jmd(receipt.amountJmd)+" recorded"} · Entry saved</p></div></div>}
        <div role="group" aria-label="Admission mode" className={"grid "+(gate?.paidPriority?"grid-cols-3":"grid-cols-2")+" gap-1 rounded-xl bg-white/5 p-1 mb-4"}>
          <button className={"min-h-12 rounded-lg font-bold flex items-center justify-center gap-2 "+(mode==="rsvp"?"bg-amber-300 text-black":"text-white")} aria-pressed={mode==="rsvp"} disabled={!!pending} onClick={()=>resetForm("rsvp")}><Users size={19}/>RSVP check-in</button>
          {gate?.paidPriority&&<button className={"min-h-12 rounded-lg font-bold flex items-center justify-center gap-2 "+(mode==="reserved"?"bg-amber-300 text-black":"text-white")} aria-pressed={mode==="reserved"} disabled={!!pending} onClick={()=>resetForm("reserved")}><Wallet size={19}/>Paid RSVP</button>}
          <button className={"min-h-12 rounded-lg font-bold flex items-center justify-center gap-2 "+(mode==="paid"?"bg-amber-300 text-black":"text-white")} aria-pressed={mode==="paid"} disabled={!!pending} onClick={()=>resetForm("paid")}><Wallet size={19}/>Paid walk-in</button>
        </div>
        <div className={"grid gap-4 "+(mode!=="paid"?"lg:grid-cols-[1fr_1fr]":"")}>
          {mode!=="paid"&&<section className="rounded-xl border border-white/10 bg-white/[.03] p-4">
            <>
              <form role="search" onSubmit={e=>{e.preventDefault();void search(query);}}>
                <label htmlFor="gate-search" className="font-bold block mb-2">{mode==="reserved"?"Find paid priority RSVP":"Find RSVP"}</label>
                <div className="flex gap-2"><input id="gate-search" type="search" className={input} value={query} onChange={e=>{setQuery(e.target.value);setSelected(null);setGuests(null);searchSeq.current++;setSearching(false);}} placeholder="Name, email or code" disabled={!!pending}/><button type="submit" className={primary+" shrink-0"} aria-label={mode==="reserved"?"Search paid RSVP":"Search RSVP"} disabled={query.trim().length<2||searching||!!pending}><Search size={21}/></button></div>
              </form>
              <p className="text-xs text-zinc-400 mt-2">Find the reservation, then record the people arriving.</p>
              {searching&&<p role="status" className="py-4">Searching…</p>}
              {guests?.length===0&&<p className="py-4">No active RSVP found. Check the spelling or use Paid walk-in.</p>}
              {guests?.map(g=><button key={g.id} className={"mt-2 w-full flex items-center justify-between gap-2 rounded-lg border p-3 text-left "+(selected?.id===g.id?"border-amber-300 bg-amber-300/10":"border-white/15")} disabled={!!pending} onClick={()=>select(g)}><span className="font-bold">{g.name}</span><span className={"text-sm whitespace-nowrap "+(g.admitted>=g.partySize?"text-emerald-300":"text-zinc-300")}>{g.admitted}/{g.partySize} admitted</span></button>)}
              {gate&&<p className="text-xs text-zinc-400 mt-4">{mode==="reserved"?`${gate.paidPriority?.reservedPeople??0} paid priority guests reserved (unpaid until recorded at gate). ${gate.paidPriority?.priorityOpen?"Priority window active; subject to venue capacity.":"Priority expires at 11:59 p.m.; admission subject to venue capacity."}`:`${gate.bookedPeople} people reserved on the active guest list.`}</p>}
            </>
          </section>}
          <section className="rounded-xl border border-white/10 bg-white/[.03] p-4">
            <h2 className="font-bold mb-2">{mode!=="paid"?(selected?selected.name:"Admission") :"Record walk-in"}</h2>
            {mode!=="rsvp"&&<p className="text-zinc-300 text-xs mb-3">{mode==="reserved"?"Paid priority RSVP is unpaid until money is received. Collect J$2,000 per person; prioritize until 11:59 p.m., subject to venue capacity. ":""}Collect payment first. This register does not charge a card.</p>}
            {!formReady?<p className="text-sm text-zinc-400">{selected?"All people on this RSVP have already been admitted.":"Select a search result to check in."}</p>:<>
              <label className="block text-sm font-semibold mb-2" htmlFor="headcount">People entering now {mode!=="paid"&&<span className="text-zinc-400">· {max} remaining</span>}</label>
              <div className="flex gap-2 items-center"><button className={secondary+" w-12"} aria-label="Remove person" disabled={people<=1||!!pending} onClick={()=>{setPeople(p=>p-1);setReceived(false);}}>−</button><input id="headcount" inputMode="numeric" type="number" min={1} max={max} className={input+" text-center text-xl font-bold"} value={people} disabled={!!pending} onChange={e=>{setPeople(Math.max(1,Math.min(max,Math.floor(Number(e.target.value)||1))));setReceived(false);}}/><button className={secondary+" w-12"} aria-label="Add person" disabled={people>=max||!!pending} onClick={()=>{setPeople(p=>p+1);setReceived(false);}}>+</button></div>
              <div className="my-4 flex items-center justify-between rounded-lg bg-black/50 p-3"><span className="text-zinc-300">Amount due</span><strong className="text-2xl text-amber-300">{amount===0?"FREE":jmd(amount)}</strong></div>
              {amount>0&&<><label htmlFor="payment-method" className="text-sm font-bold block mb-1">Payment received via</label><select id="payment-method" className={input} value={pay||"cash"} disabled={!!pending} onChange={e=>{setPay(e.target.value as Entry["paymentMethod"]);setReceived(false);}}><option value="cash">Cash</option><option value="card">Card / POS</option><option value="transfer">Transfer</option><option value="other">Other</option></select><label className="mt-3 flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-5 accent-amber-300" checked={received} disabled={!!pending} onChange={e=>setReceived(e.target.checked)}/>Confirm {jmd(amount)} received in full</label></>}
              <div className="border-t border-white/10 mt-4 pt-4"><p className="text-sm font-bold mb-2">Ask the guest (optional)</p><label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-5 accent-amber-300" checked={optIn} disabled={!!pending} onChange={e=>{setOptIn(e.target.checked);if(!e.target.checked)setEmail("");}}/>Yes, I agree to receive I Luv Hip Hop email updates and event news.</label>{optIn&&<><label className="block text-xs mt-2 mb-1" htmlFor="gate-email">Guest’s email</label><input className={input} id="gate-email" type="email" value={email} disabled={!!pending} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off"/></>}<p className="text-xs text-zinc-400 mt-2">Admission is not conditional on opting in.</p></div>
              <button className={primary+" mt-4 w-full flex items-center justify-center gap-2"} disabled={busy||!!pending||!gate?.summary.gate_open||people>max||(amount>0&&!received)} onClick={()=>void submit()}><DoorOpen size={19}/>{busy?"Recording…":amount===0?"Admit "+people:"Record payment & admit "+people}</button>
            </>}
            {error&&<p role="alert" className="mt-3 rounded-lg bg-rose-950 p-3 text-rose-100">{error}</p>}
            {pending&&<div className="mt-3 rounded-lg border border-amber-300/40 p-3"><p className="text-sm">Entry pending. Retry the same request if confirmation was lost; don’t record a new one.</p><button className={secondary+" mt-2 w-full"} disabled={busy} onClick={()=>void submit(pending)}>Retry same entry</button></div>}
          </section>
        </div>
        {gate&&<section className="mt-4 rounded-xl border border-white/10 bg-white/[.03] p-4">
          <div className="flex flex-wrap gap-2 items-center justify-between"><h2 className="font-bold">Door register</h2>{gate.canExport&&<button className={secondary+" inline-flex items-center gap-2"} onClick={()=>void exportEmails()}><Download size={16}/>Email opt-ins ({gate.summary.opt_ins})</button>}</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-zinc-300 py-3">{[["Cash",gate.summary.cash_jmd],["Card",gate.summary.card_jmd],["Transfer",gate.summary.transfer_jmd],["Other",gate.summary.other_jmd]].map(([label,n])=><span key={label}>{label}: <strong className="text-white">{jmd(Number(n))}</strong></span>)}</div>
          {gate.recent.length===0?<p className="text-sm text-zinc-400">No admissions recorded yet.</p>:gate.recent.map(r=><div key={r.request_id} className="flex justify-between gap-3 border-t border-white/10 py-3 text-sm"><span>{r.paid_priority?"Paid priority RSVP":r.guest_id?"RSVP":"Walk-in"} · {r.headcount} {r.headcount===1?"person":"people"}<small className="block text-zinc-400">{new Date(r.recorded_at).toLocaleTimeString("en-JM",{timeZone:"America/Jamaica",hour:"numeric",minute:"2-digit"})}</small></span><strong>{r.amount_jmd===0?"FREE":jmd(r.amount_jmd)+" · "+r.payment_method}</strong></div>)}
          <p className="text-xs text-zinc-400 mt-2">This is the admission register, not a payment processor. Reconcile recorded amounts with actual cash and POS receipts.</p>
        </section>}
        <Link className="mt-5 inline-flex items-center gap-2 min-h-11 text-zinc-300 text-sm" to="/event-admin/nye"><ArrowLeft size={16}/>Event administration</Link>
      </>}
      {(!user||denied)&&error&&<p role="alert" className="mt-4 rounded-lg bg-rose-950 p-3 text-rose-100">{error}</p>}
    </div>
  </main>;
}
