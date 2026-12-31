import { useCallback,useEffect,useRef,useState } from "react";
const endpoint="/api/admin?resource=nye_rsvp_controls";
type Settings={primaryLimit?:number;limit:number;enabled:boolean;cutoff:string|null;attendees:number;reservations:number;asOf:string};
type Row={name:string;partySize:number};
type PrintList={asOf:string;reservations:number;attendees:number;rows:Row[]};
type Add={action:"add";name:string;email:string;partySize:number;requestKey:string;confirmed:true};
const field="mt-1 min-h-11 w-full rounded border border-white/30 bg-black p-2 text-white";
const button="min-h-11 rounded border border-amber-300/50 px-3 py-2 font-bold text-amber-200 disabled:opacity-40";
const localCutoff=(v:string|null)=>v?new Date(Date.parse(v)-5*3600000).toISOString().slice(0,16):"";
const isoCutoff=(v:string)=>new Date(v+"-05:00").toISOString();
const jamaica=(v:string)=>new Date(v).toLocaleString("en-JM",{timeZone:"America/Jamaica"});
const escapeHtml=(v:string)=>v.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const csvCell=(v:string)=>'"'+(/^[\s\u0000-\u001f]*[=+\-@]/.test(v)?"'"+v:v).replace(/"/g,'""')+'"';
function download(name:string,content:string,mime:string){
 const url=URL.createObjectURL(new Blob([content],{type:mime}));const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function downloadList(data:PrintList,format:"html"|"csv",kind:"comp"|"paid"="comp"){
 const paid=kind==="paid";const title=paid?"NYE paid priority reservations (pay at gate)":"NYE complimentary RSVP guest list";const filename=paid?"ILHH-NYE-paid-priority":"ILHH-NYE-complimentary";
 if(!Array.isArray(data.rows)||data.rows.length!==data.reservations||data.rows.reduce((n,r)=>n+r.partySize,0)!==data.attendees)throw Error("The full list could not be verified.");
 if(format==="csv"){download(filename+".csv","\uFEFFGuest name,Party size,Checked in\r\n"+data.rows.map(r=>csvCell(r.name)+","+r.partySize+",").join("\r\n"),"text/csv;charset=utf-8");return;}
 download(filename+"-print.html",`<!doctype html><html lang="en"><meta charset="utf-8"><title>ILHH ${title}</title><style>body{font:14px Arial,sans-serif;margin:24px;color:#111}h1{font-size:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #777;padding:9px;text-align:left}tr{break-inside:avoid}thead{display:table-header-group}td:last-child{width:24%}@page{size:A4;margin:15mm}@media print{body{margin:0}}</style><h1>I Luv Hip Hop · ${title}</h1><p>Dec 31, 2026 · Dulcé Lounge · ${data.reservations} reservations · ${data.attendees} people</p><p>Private gate copy · Snapshot: ${escapeHtml(jamaica(data.asOf))} Jamaica time. Verify against live gate records before admitting anyone. ${paid?"Priority until 11:59 p.m. Jamaica; subject to venue capacity. J$2,000 per person at gate. A reservation is not proof of payment; confirm actual payment and live admission record.":"Complimentary RSVP entry closes at 10 p.m.; J$2,000 per person thereafter."}</p><table><thead><tr><th>#</th><th>Guest name</th><th>People</th><th>Checked in / notes</th></tr></thead><tbody>${data.rows.map((r,i)=>`<tr><td>${i+1}</td><td>${escapeHtml(r.name)}</td><td>${r.partySize}</td><td>&#9744;</td></tr>`).join("")}</tbody></table></html>`,"text/html;charset=utf-8");
}
export default function NyeRsvpControls({authHeader,onChanged}:{authHeader:string;onChanged:()=>void}){
 const [settings,setSettings]=useState<Settings|null>(null),[limit,setLimit]=useState(""),[cutoff,setCutoff]=useState(""),[enabled,setEnabled]=useState(false);
 const [ack,setAck]=useState(false),[addAck,setAddAck]=useState(false),[name,setName]=useState(""),[email,setEmail]=useState(""),[party,setParty]=useState("1");
 const [message,setMessage]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[pending,setPending]=useState<Add|null>(null),[receipt,setReceipt]=useState<{code:string;people:number}|null>(null);
 const lock=useRef(false);
 const latest=useRef(authHeader);latest.current=authHeader;
 const request=useCallback(async(body?:object)=>{
  const response=await fetch(endpoint,{method:body?"POST":"GET",headers:{Authorization:authHeader,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:"no-store"});
  const data=await response.json();if(!response.ok){const err=Error(typeof data.error==="string"?data.error:"Unable to verify request.");Object.assign(err,{status:response.status});throw err;}return data;
 },[authHeader]);
 const load=useCallback(async()=>{
  const data:Settings=await request();if(latest.current!==authHeader)return;
  if(!Number.isInteger(data.limit)||!Number.isInteger(data.attendees)||typeof data.enabled!=="boolean")throw Error("Settings unavailable.");
  setSettings(data);setLimit(String(data.limit));setCutoff(localCutoff(data.cutoff));setEnabled(data.enabled);setAck(false);
 },[request,authHeader]);
 useEffect(()=>{void load().catch(()=>setError("Owner controls unavailable. Refresh before making changes."));},[load]);
 async function run(work:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError("");setMessage("");try{await work();}catch(e){setError(e instanceof Error?e.message:"Could not verify request.");}finally{lock.current=false;setBusy(false);}}
 async function configure(){
  if(!settings||!ack)return;
  const next=isoCutoff(cutoff);await request({action:"configure",expectedLimit:settings.limit,expectedEnabled:settings.enabled,expectedCutoff:settings.cutoff,limit:Number(limit),enabled,cutoff:next,confirmed:true});
  setMessage("RSVP settings saved.");await load();onChanged();
 }
 async function add(){
  if(!pending&&!addAck)return;
  const body: Add=pending??{action:"add",name:name.trim(),email:email.trim(),partySize:Number(party),requestKey:crypto.randomUUID(),confirmed:true};setPending(body);
  try{
   const result=await request(body);
   if(result.outcome!=="confirmed"||typeof result.confirmationCode!=="string"||result.partySize!==body.partySize)throw Error("Uncertain result; retry the same entry.");
   setPending(null);setName("");setEmail("");setParty("1");setAddAck(false);setReceipt({code:result.confirmationCode,people:result.partySize});
   setMessage("RSVP confirmed. No automatic email was sent; give this code to the guest.");await load();onChanged();
  }catch(e){const status=(e as {status?:number})?.status;if(status&&status<500)setPending(null);throw e;}
 }
 const dual=!!settings?.primaryLimit;
 const past=settings?Date.parse(settings.asOf)>=Date.parse(dual?"2026-12-31T22:00:00Z":"2027-01-01T03:00:00Z"):true;
 const currentState=settings?(settings.enabled&&settings.cutoff&&Date.parse(settings.cutoff)>Date.parse(settings.asOf)?settings.attendees>=settings.limit||(settings.primaryLimit!==undefined&&settings.reservations>=settings.primaryLimit)?"Full":"Open":"Closed"):"Unavailable";
 const changeValid=Number.isInteger(Number(limit))&&Number(limit)>=Math.max(1,settings?.attendees??0)&&Number(limit)<=(settings?.limit===150&&dual?150:100)&&(!dual||Number(limit)===settings?.limit)&&Boolean(cutoff)&&(!enabled||!!settings&&Date.parse(isoCutoff(cutoff))>Date.parse(settings.asOf));
 return <section aria-label="NYE RSVP owner controls" className="mb-5 space-y-4 rounded-lg border border-amber-300/40 p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-xl font-bold text-amber-200">RSVP administration</h4><p className="text-sm text-gray-300">Owner only · NYE event</p></div><button className={button} disabled={busy} onClick={()=>void run(load)}>Refresh settings</button></div>
  {settings&&<div className="grid grid-cols-2 gap-2 rounded bg-white/5 p-3 sm:grid-cols-4"><div><span className="text-xs text-gray-300">Status</span><p className="font-bold">{currentState}</p></div><div><span className="text-xs text-gray-300">Confirmed people</span><p className="font-bold">{settings.attendees}</p></div><div><span className="text-xs text-gray-300">Capacity</span><p className="font-bold">{settings.limit}</p></div><div><span className="text-xs text-gray-300">Remaining people</span><p className="font-bold">{Math.max(0,settings.limit-settings.attendees)}</p></div></div>}
  {settings&&dual&&<div className="grid grid-cols-3 gap-2 rounded bg-white/5 p-3"><div><span className="text-xs text-gray-300">Direct RSVPs</span><p className="font-bold">{settings.reservations}/{settings.primaryLimit}</p></div><div><span className="text-xs text-gray-300">Plus-ones</span><p className="font-bold">{settings.attendees-settings.reservations}</p></div><div><span className="text-xs text-gray-300">Direct places left</span><p className="font-bold">{Math.max(0,Math.min((settings.primaryLimit??0)-settings.reservations,settings.limit-settings.attendees))}</p></div></div>}
  <div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={()=>void run(async()=>{downloadList(await request({action:"export"}),"html");setMessage("Printable list downloaded. Open the HTML file and print.");})}>Download printable guest list</button><button className={button} disabled={busy} onClick={()=>void run(async()=>{downloadList(await request({action:"export"}),"csv");setMessage("Guest list CSV downloaded.");})}>Download CSV</button></div>
  <p className="text-xs text-gray-300">Above: complimentary RSVP list only. Separate paid priority reservations (not proof of payment):</p>
  <div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={()=>void run(async()=>{downloadList(await request({action:"export_paid"}),"html","paid");setMessage("Paid priority printable list downloaded. Open the HTML file and print.");})}>Download printable paid priority list</button><button className={button} disabled={busy} onClick={()=>void run(async()=>{downloadList(await request({action:"export_paid"}),"csv","paid");setMessage("Paid priority CSV downloaded.");})}>Download paid priority CSV</button></div>
  <p className="text-xs text-gray-300">Downloads contain guest names and party sizes only. Keep both gate copies private.</p>
  {settings&&<form className="space-y-3 border-t border-white/15 pt-4" onSubmit={e=>{e.preventDefault();void run(configure);}}>
   <h5 className="font-bold">Public RSVP settings</h5>
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-sm">Complimentary people capacity<input required className={field} type="number" min={Math.max(1,settings.attendees)} max={dual?150:100} value={limit} disabled={busy||past||dual} onChange={e=>{setLimit(e.target.value);setAck(false);}}/></label>
    <label className="text-sm">RSVP cutoff (Jamaica time)<input required className={field} type="datetime-local" min="2026-12-31T00:00" max={dual?"2026-12-31T17:00":"2026-12-31T22:00"} value={cutoff} disabled={busy||past||dual} onChange={e=>{setCutoff(e.target.value);setAck(false);}}/></label>
   </div>
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={enabled} disabled={busy||past} onChange={e=>{setEnabled(e.target.checked);setAck(false);}}/>Enable public RSVP (uncheck to close; set a future cutoff to reopen)</label>
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={ack} disabled={busy||past} onChange={e=>setAck(e.target.checked)}/>I reviewed the capacity and Jamaica-time cutoff.</label>
   <button className={button} disabled={busy||past||!ack||!changeValid}>Save RSVP settings</button>
   <p className="text-xs text-gray-300">{dual?"Complimentary RSVP: up to 100 direct registrations, 150 total people, or 5 p.m. Jamaica, whichever comes first. Paid priority is separately capped at 100 people. Existing confirmations and the 10 p.m. admission deadline are unchanged.":"The complimentary allocation is capped at 100 people alongside the separate 100-person paid priority allocation. Changes do not alter existing confirmed parties or the 10 p.m. complimentary admission deadline."}</p>
  </form>}
  {settings&&<form className="space-y-3 border-t border-white/15 pt-4" onSubmit={e=>{e.preventDefault();void run(add);}}>
   <h5 className="font-bold">Manually add confirmed RSVP</h5>
   <p className="text-sm text-gray-300">{dual?"Only while the complimentary RSVP is open, until 5 p.m. or either approved cap is reached. No email is sent automatically.":"Works after public RSVP closes, until 10 p.m., within the same complimentary capacity. No email is sent automatically."}</p>
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-sm">Guest's full name<input className={field} required minLength={2} maxLength={100} value={name} disabled={busy||past||!!pending} onChange={e=>{setName(e.target.value);setAddAck(false);}}/></label>
    <label className="text-sm">Guest's email<input className={field} required type="email" maxLength={254} value={email} disabled={busy||past||!!pending} onChange={e=>{setEmail(e.target.value);setAddAck(false);}}/></label>
    <label className="text-sm">Total people including guest<input className={field} required type="number" min={1} max={6} value={party} disabled={busy||past||!!pending} onChange={e=>{setParty(e.target.value);setAddAck(false);}}/></label>
   </div>
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={addAck} disabled={busy||past||!!pending} onChange={e=>setAddAck(e.target.checked)}/>I confirm these guest details and will communicate the confirmation directly.</label>
   <button className={button} disabled={busy||(!pending&&(past||!addAck||(dual&&currentState!=="Open")||Number(party)>Math.max(0,settings.limit-settings.attendees)))}>{pending?"Retry same entry":"Confirm manual RSVP"}</button>
   {pending&&<p className="text-amber-200 text-sm">The previous result is uncertain. Retry this exact entry or check the guest list before refreshing the page.</p>}
   {receipt&&<div role="status" className="rounded border border-emerald-400/40 p-3 text-sm"><strong>Confirmed {receipt.people} {receipt.people===1?"person":"people"}</strong><p className="break-all">Code: {receipt.code}</p><p>No automatic email sent.</p><button className={button} type="button" onClick={()=>setReceipt(null)}>Dismiss code</button></div>}
  </form>}
  {message&&<p role="status" className="text-emerald-200 text-sm">{message}</p>}{error&&<p role="alert" className="text-rose-200 text-sm">{error}</p>}
 </section>;
}

// This component is deliberately export-only. The API checks the exact current event grant
// on every request, including expiry and revocation; it does not load owner settings.
export function NyeStaffRsvpExport({authHeader}:{authHeader:string}){
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
 const lock=useRef(false);
 async function exportList(format:"html"|"csv",kind:"comp"|"paid"="comp"){
  if(lock.current)return;
  lock.current=true;setBusy(true);setNotice("");setError("");
  try{
   const response=await fetch(endpoint,{method:"POST",headers:{Authorization:authHeader,"Content-Type":"application/json"},body:JSON.stringify({action:kind==="paid"?"export_paid":"export"}),cache:"no-store"});
   const data=await response.json();
   if(!response.ok)throw Error(typeof data.error==="string"?data.error:"Could not verify the guest list.");
   downloadList(data,format,kind);
   setNotice(format==="html"?"Printable list downloaded. Open the HTML file and print.":"Guest list CSV downloaded.");
  }catch(e){setError(e instanceof Error?e.message:"Could not verify the download. Refresh and check your access.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <section aria-label="NYE staff guest list export" className="mb-5 space-y-3 rounded-lg border border-amber-300/40 p-4">
  <h4 className="text-xl font-bold text-amber-200">Print the NYE guest list</h4>
  <p className="text-sm text-gray-300">Event-only access until 2 a.m. Jamaica, Jan 1. Names and party sizes only. Keep the gate copy private.</p>
  <div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={()=>void exportList("html")}>Download printable guest list</button><button className={button} disabled={busy} onClick={()=>void exportList("csv")}>Download CSV</button></div>
  <p className="text-xs text-gray-300">Above: complimentary RSVP list. Paid priority reservations are a separate list, not proof of payment:</p>
  <div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={()=>void exportList("html","paid")}>Download printable paid priority list</button><button className={button} disabled={busy} onClick={()=>void exportList("csv","paid")}>Download paid priority CSV</button></div>
  {notice&&<p role="status" className="text-emerald-200 text-sm">{notice}</p>}{error&&<p role="alert" className="text-rose-200 text-sm">{error}</p>}
 </section>;
}
