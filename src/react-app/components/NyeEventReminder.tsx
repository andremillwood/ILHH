import {useRef,useState} from "react";

type Phase="initial"|"catchup";
type Preview={campaign:string;phase:Phase;cutoff:string;eligible:number;activePrimary:number;complimentaryPrimary:number;paidPriorityPrimary:number;invalid:number;duplicates:number;phaseExcluded:number;digest:string;messageDigest:string;batchSize:number;subject:string;body:string;from:string;replyTo:string;sendOpen:boolean};
type Run={digest:string;messageDigest:string;eligible:number;offset:number;stopped:string|null;unknown:number;rejected:number};
type Checkpoint={cutoff:string;runs:Partial<Record<Phase,Run>>};
const endpoint="/api/admin?resource=nye_event_reminder";
const storageKey="ilhh-nye-event-reminder-v1-aggregate";
const hash=(s:unknown)=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const integer=(s:unknown):s is number=>typeof s==="number"&&Number.isSafeInteger(s)&&s>=0;
const phaseValid=(s:unknown):s is Phase=>s==="initial"||s==="catchup";
function validRun(x:unknown):x is Run{
 if(!x||typeof x!=="object")return false;
 const r=x as Run;
 return hash(r.digest)&&hash(r.messageDigest)&&integer(r.eligible)&&integer(r.offset)&&r.offset<=r.eligible&&integer(r.unknown)&&integer(r.rejected)&&(r.stopped===null||typeof r.stopped==="string");
}
function readCheckpoint():Checkpoint|null{
 try{
  const raw=localStorage.getItem(storageKey);if(!raw)return null;
  const p=JSON.parse(raw);
  if(typeof p.cutoff!=="string"||!Number.isFinite(Date.parse(p.cutoff))||!p.runs||typeof p.runs!=="object")return null;
  const runs:Checkpoint["runs"]={};
  for(const key of ["initial","catchup"] as const)if(validRun(p.runs[key]))runs[key]=p.runs[key];
  return {cutoff:p.cutoff,runs};
 }catch{return null;}
}
function validPreview(x:unknown,phase:Phase):x is Preview{
 if(!x||typeof x!=="object")return false;
 const p=x as Preview;
 return p.campaign==="ilhh-nye-2026-event-reminder-v1"&&p.phase===phase&&phaseValid(p.phase)&&typeof p.cutoff==="string"&&Number.isFinite(Date.parse(p.cutoff))
  &&[p.eligible,p.activePrimary,p.complimentaryPrimary,p.paidPriorityPrimary,p.invalid,p.duplicates,p.phaseExcluded].every(integer)
  &&p.eligible<=200&&p.batchSize===5&&hash(p.digest)&&hash(p.messageDigest)&&typeof p.subject==="string"&&typeof p.body==="string"&&typeof p.from==="string"&&typeof p.replyTo==="string"&&typeof p.sendOpen==="boolean";
}
function newRun(p:Preview,prior?:Run):Run{
 if(prior&&prior.digest===p.digest&&prior.messageDigest===p.messageDigest&&prior.eligible===p.eligible)return prior.stopped==="audience_changed"?{...prior,stopped:null}:prior;
 // Never skip offsets on a new snapshot. Provider key deduplicates previously
 // accepted recipients; retain a manual-review stop from the previous attempt.
 return {digest:p.digest,messageDigest:p.messageDigest,eligible:p.eligible,offset:0,stopped:prior?.stopped==="audience_changed"?null:prior?.stopped||null,unknown:prior?.unknown||0,rejected:prior?.rejected||0};
}
export default function NyeEventReminder({authHeader}:{authHeader:string}){
 const [open,setOpen]=useState(false);
 const [checkpoint,setCheckpoint]=useState<Checkpoint|null>(readCheckpoint);
 const saved=useRef(checkpoint);
 const [preview,setPreview]=useState<Preview|null>(null);
 const [busy,setBusy]=useState(false);
 const locked=useRef(false);
 const [confirm,setConfirm]=useState(false);
 const [reviewed,setReviewed]=useState(false);
 const [error,setError]=useState("");
 const [restoreCutoff,setRestoreCutoff]=useState("");
 // Only aggregate identifiers, the cutoff and acknowledged coverage are stored.
 function persist(p:Checkpoint){
  try{localStorage.setItem(storageKey,JSON.stringify(p));saved.current=p;setCheckpoint(p);return true;}
  catch{setError("Cannot save reminder checkpoint. Sending is paused.");return false;}
 }
 async function review(phase:Phase){
  if(locked.current)return;locked.current=true;setBusy(true);setError("");setConfirm(false);setReviewed(false);setPreview(null);
  try{
   const original=saved.current?.cutoff||restoreCutoff.trim();
   const suffix="&phase="+phase+(original?"&cutoff="+encodeURIComponent(original):"");
   const r=await fetch(endpoint+suffix,{headers:{Authorization:authHeader},cache:"no-store"});
   const p=await r.json();if(!r.ok)throw Error(typeof p.error==="string"?p.error:"Reminder preview unavailable.");
   if(!validPreview(p,phase)||saved.current&&saved.current.cutoff!==p.cutoff)throw Error("Exact reminder preview could not be verified.");
   const prior=saved.current;
   const cp={cutoff:p.cutoff,runs:{...prior?.runs,[phase]:newRun(p,prior?.runs[phase])}};
   if(persist(cp))setPreview(p);
  }catch(e){setError(e instanceof Error?e.message:"Reminder preview unavailable.");}
  finally{locked.current=false;setBusy(false);}
 }
 async function send(){
  const p=preview,cp=saved.current;
  if(!p||!cp||locked.current||!confirm||!p.sendOpen)return;
  const prior=cp.runs[p.phase];
  if(!prior||prior.digest!==p.digest||prior.messageDigest!==p.messageDigest||prior.eligible!==p.eligible||prior.offset>=p.eligible||prior.stopped&&!reviewed)return;
  locked.current=true;setBusy(true);setError("");setConfirm(false);setReviewed(false);
  let current:Run={...prior,stopped:null,unknown:0,rejected:0};
  function saveRun(){return persist({cutoff:p!.cutoff,runs:{...saved.current?.runs,[p!.phase]:current}});}
  if(!saveRun()){locked.current=false;setBusy(false);return;}
  try{
   while(current.offset<p.eligible){
    const begin=current.offset;
    current={...current,stopped:"batch_in_flight",unknown:1};
    if(!saveRun())break;
    const response=await fetch(endpoint,{method:"POST",headers:{Authorization:authHeader,"Content-Type":"application/json"},cache:"no-store",
     body:JSON.stringify({campaign:p.campaign,phase:p.phase,cutoff:p.cutoff,count:p.eligible,digest:p.digest,messageDigest:p.messageDigest,offset:begin,confirm:true})});
    const a=await response.json().catch(()=>null);
    if(response.status===409){current={...current,stopped:"audience_changed",unknown:0};saveRun();setError("Audience changed. Refresh the same phase; no further email was queued.");break;}
    if(!response.ok||!a||a.campaign!==p.campaign||a.phase!==p.phase||a.cutoff!==p.cutoff||a.digest!==p.digest||a.messageDigest!==p.messageDigest||a.offset!==begin
      ||a.eligible!==p.eligible||!integer(a.accepted)||a.accepted>5||!integer(a.unknown)||a.unknown>1||!integer(a.rejected)||a.rejected>1||!integer(a.nextOffset)||a.nextOffset!==begin+a.accepted||a.nextOffset>p.eligible
      ||!(a.stopped===null||typeof a.stopped==="string")||typeof a.complete!=="boolean"||a.complete!==(a.nextOffset===p.eligible&&!a.stopped)){
     throw Error("Batch outcome could not be confirmed. Check the original provider operation before retrying.");
    }
    current={...current,offset:a.nextOffset,stopped:a.stopped,unknown:a.unknown,rejected:a.rejected};
    if(!saveRun())break;
    if(a.stopped){setError("Sending stopped: "+a.stopped+". No automatic retry.");break;}
    if(a.nextOffset===begin)throw Error("Batch made no confirmed progress. Review before retrying.");
   }
  }catch(e){current={...current,stopped:"request_unconfirmed",unknown:1};saveRun();setError(e instanceof Error?e.message:"Batch outcome unconfirmed.");}
  finally{locked.current=false;setBusy(false);}
 }
 const run=preview?checkpoint?.runs[preview.phase]:null;
 const complete=!!preview&&!!run&&run.offset===preview.eligible&&!run.stopped;
 const reviewNeeded=!!run?.stopped&&run.stopped!=="audience_changed";
 return <section className="mb-6 rounded-lg border border-white/20 bg-black/40 p-4 text-white" aria-label="NYE event reminder">
  <button type="button" className="min-h-11 font-heading text-amber-200" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>NYE event reminder</button>
  {open&&<div className="space-y-3">
   <p className="text-sm text-gray-300">One event reminder per active primary address, complimentary and paid priority. Initial send and new RSVP catch-up after 5 p.m. Jamaica. No guest addresses are shown.</p>
   {!checkpoint&&<label className="block text-xs text-gray-300">Restore previous cutoff if needed (UTC ISO)<input type="text" value={restoreCutoff} disabled={busy} className="mt-1 block w-full rounded border border-white/20 bg-black p-2 text-white" onChange={e=>setRestoreCutoff(e.target.value)} placeholder="Leave blank for first send" /></label>}
   <div className="flex flex-wrap gap-2">
    <button type="button" className="min-h-11 rounded border border-white/30 px-3" disabled={busy} onClick={()=>void review("initial")}>Review initial reminder</button>
    <button type="button" className="min-h-11 rounded border border-white/30 px-3" disabled={busy||!checkpoint} onClick={()=>void review("catchup")}>Review 5 p.m. catch-up</button>
   </div>
   {checkpoint&&<p className="text-xs text-gray-300">Original audience cutoff: {checkpoint.cutoff}. {checkpoint.runs.initial?<>Initial provider-confirmed coverage {checkpoint.runs.initial.offset}/{checkpoint.runs.initial.eligible}. </>:null}{checkpoint.runs.catchup?<>Catch-up coverage {checkpoint.runs.catchup.offset}/{checkpoint.runs.catchup.eligible}.</>:null}</p>}
   {error&&<p role="alert" className="text-sm text-amber-200">{error}</p>}
   {preview&&run&&<>
    <p className="font-bold">{preview.eligible} unique eligible recipients for {preview.phase==="initial"?"initial reminder":"new RSVP catch-up"}.</p>
    <p className="text-sm text-gray-300">{preview.complimentaryPrimary} active complimentary primary · {preview.paidPriorityPrimary} paid priority primary · {preview.invalid} invalid · {preview.duplicates} duplicate rows · {preview.phaseExcluded} excluded by phase.</p>
    <p className="text-sm text-gray-300">From: {preview.from} · Reply: {preview.replyTo}</p>
    <details className="rounded border border-white/20 p-3"><summary className="min-h-11 cursor-pointer font-bold">{preview.subject}</summary><p className="whitespace-pre-line text-sm text-gray-200">{preview.body}</p></details>
    {run.stopped==="audience_changed"?<p className="text-sm text-amber-200">Refresh the exact phase before continuing; revised snapshots start at offset zero.</p>:null}
    {reviewNeeded&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reviewed} disabled={busy} onChange={e=>setReviewed(e.target.checked)}/> I reviewed the original provider outcome and approve resuming the same protected request.</label>}
    {!complete&&preview.eligible>0&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/> Send this exact approved reminder to the reviewed phase, using existing provider only.</label>}
    <button type="button" disabled={busy||!preview.sendOpen||!confirm||complete||preview.eligible===0||run.stopped==="audience_changed"||reviewNeeded&&!reviewed} className="min-h-11 rounded bg-amber-300 px-4 py-2 font-bold text-black disabled:opacity-40" onClick={()=>void send()}>{busy?"Working…":complete?"Coverage confirmed":"Send approved reminder"}</button>
    <p role="status" className="text-sm text-emerald-200">Provider-confirmed coverage: {run.offset} of {run.eligible}. {run.unknown?run.unknown+" unknown; ":null}{run.rejected?run.rejected+" rejected; ":null}{run.stopped&&!busy?"Stopped. ":""}{busy?"Working; keep this page open. ":""}Acceptance includes protected replays, not proof of delivery or reading.</p>
   </>}
  </div>}
 </section>;
}
