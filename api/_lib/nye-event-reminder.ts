import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { emailSenders } from './email.js';

export const REMINDER = 'ilhh-nye-2026-event-reminder-v1';
export const OWNER='andremillwood@gmail.com';
export const EVENT_ID=51;
export const EVENT_DATE='2026-12-31';
// Owner-approved send time must be reflected here before release. Whole window
// closes well within the provider's documented 24h idempotency retention.
export const SEND_START=Date.parse('2026-12-31T18:47:00Z');
export const CATCHUP_START=Date.parse('2026-12-31T22:00:00Z');
export const SEND_END=Date.parse('2027-01-01T02:00:00Z');
const MAX_PRIMARY_PER_TYPE=100;
const MAX_BATCH=5;
export const SUBJECT="Tonight: I Luv Hip Hop NYE | Let's bring in 2027 together";
export const BODY=[
 "Hi there,",
 "Tonight, we're bringing in 2027 in true I Luv Hip Hop style at Dulcé Lounge!",
 "Doors open at 9 p.m. We encourage you to come out early and enjoy the full Great Gatsby Masquerade experience. Masks are encouraged, and a limited number will be available for guests.",
 "Here's what we have in store:\n• A free drink on entry, powered by Monymusk and CPJ.\n• J$500 drink specials, powered by Monymusk.\n• Special thanks to Wisynco, our beverage partner.",
 "Complimentary RSVP admission is valid before 10 p.m. For those who reserved paid priority entry, J$2,000 per person is payable at the gate, with priority until 11:59 p.m., subject to venue capacity.",
 "Come early, celebrate with us and let's make the last night of 2026 one to remember.",
 "See you tonight!\nThe I Luv Hip Hop Team",
 "18 years or older | Drink responsibly\nilovehiphopja.com"
].join('\n\n');

const sha=(value:string)=>createHash('sha256').update(value).digest('hex');
const normalize=(value:unknown)=>typeof value==='string'?value.trim().toLowerCase():'';
const validEmail=(email:string)=>email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&!/@(?:example\.(?:com|net|org)|localhost)$|\.(?:test|invalid|localhost)$/i.test(email);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function recipientKey(email:string){return REMINDER+'/'+sha(normalize(email));}
export function sendOpen(env:string|undefined,now=Date.now()){return env==='production'&&now>=SEND_START&&now<SEND_END;}
export function messageDigest(){return sha(JSON.stringify([emailSenders.events,OWNER,SUBJECT,BODY]));}

type Row={id:string;email:string|null;created_at:string};
type Phase='initial'|'catchup';
type Kind='comp'|'paid';
type Ref={id:string;kind:Kind;createdAt:number};
type Recipient={email:string;refs:Ref[]};
type Audience={recipients:Recipient[];comp:number;paid:number;invalid:number;duplicates:number;both:number;eligible:number;phaseExcluded:number;digest:string};
export function audienceFor(compRows:Row[],paidRows:Row[],phase:Phase='initial',cutoff=Infinity):Audience{
 if(compRows.length>MAX_PRIMARY_PER_TYPE||paidRows.length>MAX_PRIMARY_PER_TYPE)throw Error('Audience limit');
 const index=new Map<string,Recipient>();
 let invalid=0;
 for(const [kind,rows] of [['comp',compRows],['paid',paidRows]] as const){
  const seen=new Set<string>();
  for(const row of rows){
   if(!row||typeof row.id!=='string'||!uuid.test(row.id)||seen.has(row.id))throw Error('Invalid audience');
   const createdAt=Date.parse(row.created_at);
   if(!Number.isFinite(createdAt))throw Error('Invalid audience time');
   seen.add(row.id);
   const email=normalize(row.email);
   if(!validEmail(email)){invalid++;continue;}
   const recipient=index.get(email)||{email,refs:[]};
   recipient.refs.push({id:row.id,kind,createdAt});index.set(email,recipient);
  }
 }
 const all=[...index.values()].sort((a,b)=>a.email<b.email?-1:a.email>b.email?1:0);
 // Partition by the first observed active primary enrollment for this address.
 // Never attempt old active recipients in catch-up; the identical provider
 // key also protects addresses whose original reservation was cancelled.
 const recipients=all.filter(r=>phase==='initial'?r.refs.some(x=>x.createdAt<cutoff):r.refs.every(x=>x.createdAt>=cutoff));
 for(const r of recipients)r.refs=r.refs.filter(x=>phase==='initial'?x.createdAt<cutoff:x.createdAt>=cutoff);
 const both=recipients.filter(r=>r.refs.some(x=>x.kind==='comp')&&r.refs.some(x=>x.kind==='paid')).length;
 const duplicates=compRows.length+paidRows.length-invalid-all.length;
 // Digest binds exact source IDs as well as normalized recipients, so edited or
 // replaced reservations force a new preview instead of trusting an old batch.
 const digest=sha(JSON.stringify([phase,Number.isFinite(cutoff)?cutoff:null,recipients.map(r=>[recipientKey(r.email),r.refs.filter(x=>phase==='initial'?x.createdAt<cutoff:x.createdAt>=cutoff).map(x=>x.kind+':'+x.id+':'+x.createdAt).sort()])]));
 return {recipients,comp:compRows.length,paid:paidRows.length,invalid,duplicates,both,eligible:recipients.length,phaseExcluded:all.length-recipients.length,digest};
}

function rowsQuery(db:SupabaseClient,kind:Kind){
 const q=db.from(kind==='comp'?'event_guest_list_entries':'nye_paid_priority_reservations').select('id,email,created_at',{count:'exact'}).eq('event_id',EVENT_ID);
 return (kind==='comp'?q.is('cancelled_at',null):q).order('id',{ascending:true}).limit(MAX_PRIMARY_PER_TYPE+1).abortSignal(AbortSignal.timeout(3000));
}
async function loadAudience(db:SupabaseClient,phase:Phase,cutoff:number):Promise<Audience>{
 const {data:event,error:eventError}=await db.from('events').select('id,event_date').eq('id',EVENT_ID).maybeSingle();
 if(eventError||event?.id!==EVENT_ID||event?.event_date!==EVENT_DATE)throw Error('Event unverified');
 const [comp,paid]=await Promise.all([rowsQuery(db,'comp'),rowsQuery(db,'paid')]);
 for(const x of [comp,paid]){
  if(x.error||!Array.isArray(x.data)||x.count==null||x.count!==x.data.length||x.count>MAX_PRIMARY_PER_TYPE)throw Error('Audience incomplete');
 }
 return audienceFor(comp.data!,paid.data!,phase,cutoff);
}
async function activeRecipient(db:SupabaseClient,recipient:Recipient):Promise<boolean>{
 const checks=await Promise.all(recipient.refs.map(async ref=>{
  const query=db.from(ref.kind==='comp'?'event_guest_list_entries':'nye_paid_priority_reservations').select('id,email,created_at').eq('event_id',EVENT_ID).eq('id',ref.id);
  const {data,error}=await (ref.kind==='comp'?query.is('cancelled_at',null):query).abortSignal(AbortSignal.timeout(2500)).maybeSingle();
  if(error)throw Error('Active recheck failed');
  return data?.id===ref.id&&normalize(data.email)===recipient.email&&Date.parse(data.created_at)===ref.createdAt;
 }));
 // A cross-listed recipient remains eligible only if at least one current,
 // active primary reservation still matches the address. Paid priority has
 // no cancellation field in the released event-51 schema.
 return checks.some(Boolean);
}

type ProviderResult={state:'accepted'|'unknown'|'rejected'|'unavailable';reason?:string};
type Sender=(email:string)=>Promise<ProviderResult>;
export async function providerSend(email:string,sendFetch=fetch):Promise<ProviderResult>{
 if(!process.env.RESEND_API_KEY)return {state:'unavailable',reason:'email_service_unavailable'};
 if(!validEmail(normalize(email)))return {state:'rejected',reason:'invalid_recipient'};
 try{
  const result=await sendFetch('https://api.resend.com/emails',{
   method:'POST',signal:AbortSignal.timeout(4500),headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':recipientKey(email)},
   body:JSON.stringify({from:emailSenders.events,to:[normalize(email)],reply_to:OWNER,subject:SUBJECT,text:BODY})
  });
  const data=await result.json().catch(()=>null);
  if(result.ok&&typeof data?.id==='string'&&data.id.length>0&&data.id.length<=200)return {state:'accepted'};
  if(result.status===429)return {state:'rejected',reason:'provider_quota_or_rate_limit'};
  if(result.status>=400&&result.status<500&&result.status!==409&&result.status!==408)return {state:'rejected',reason:'provider_rejected'};
  // Network, ambiguous 2xx, conflict or server errors may conceal acceptance.
  // Stop and reconcile using the same immutable key only within the window.
  return {state:'unknown',reason:'provider_unconfirmed'};
 }catch{return {state:'unknown',reason:'provider_unconfirmed'};}
}
const delay=()=>new Promise<void>(resolve=>setTimeout(resolve,650));
function publicAudience(a:Audience){return {complimentaryPrimary:a.comp,paidPriorityPrimary:a.paid,activePrimary:a.comp+a.paid,invalid:a.invalid,duplicates:a.duplicates,bothLists:a.both,phaseExcluded:a.phaseExcluded,eligible:a.eligible,digest:a.digest};}
export async function reminderHandler(req:VercelRequest,res:VercelResponse,db:SupabaseClient,actor:string|null,verified:boolean,sender:Sender=providerSend,pause:()=>Promise<void>=delay){
 res.setHeader('Cache-Control','private, no-store');
 if(!verified||actor?.toLowerCase()!==OWNER)return res.status(403).json({error:'Owner access required'});
 if(process.env.VERCEL_ENV!=='production'||Date.now()>=SEND_END)return res.status(410).json({error:'Reminder closed'});
 if(req.method!=='GET'&&req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 if(req.method==='POST'&&!sendOpen(process.env.VERCEL_ENV))return res.status(410).json({error:'Reminder sending has not opened'});
 try{
  const b=req.body;
  const phaseRaw=req.method==='GET'?req.query?.phase??'initial':b?.phase;
  if(phaseRaw!=='initial'&&phaseRaw!=='catchup')return res.status(400).json({error:'Select initial or catch-up'});
  const phase:Phase=phaseRaw;
  if(phase==='catchup'&&Date.now()<CATCHUP_START)return res.status(410).json({error:'Catch-up opens after 5 p.m. Jamaica'});
  const supplied=req.method==='GET'?req.query?.cutoff:b?.cutoff;
  const cutoff=typeof supplied==='string'?Date.parse(supplied):req.method==='GET'&&phase==='initial'&&supplied===undefined?Math.min(Math.max(Date.now(),SEND_START),CATCHUP_START):NaN;
  if(!Number.isFinite(cutoff)||cutoff<SEND_START||cutoff>CATCHUP_START||(cutoff>Date.now()&&req.method==='POST')||(typeof supplied==='string'&&supplied!==new Date(cutoff).toISOString()))
   return res.status(400).json({error:'Original initial audience cutoff required'});
  const a=await loadAudience(db,phase,cutoff);
  const common={campaign:REMINDER,phase,cutoff:new Date(cutoff).toISOString(), ...publicAudience(a), messageDigest:messageDigest(), batchSize:MAX_BATCH};
  if(req.method==='GET')return res.status(200).json({...common,subject:SUBJECT,body:BODY,from:emailSenders.events,replyTo:OWNER,sendOpen:sendOpen(process.env.VERCEL_ENV),startsAt:new Date(SEND_START).toISOString(),catchupStartsAt:new Date(CATCHUP_START).toISOString(),endsAt:new Date(SEND_END).toISOString()});
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['campaign','confirm','count','digest','messageDigest','offset','phase','cutoff'].includes(k))
   ||b.campaign!==REMINDER||b.confirm!==true||b.messageDigest!==messageDigest()||!Number.isSafeInteger(b.offset)||b.offset<0)return res.status(400).json({error:'Exact reviewed reminder and batch confirmation required'});
  if(b.count!==a.eligible||b.digest!==a.digest||b.offset>a.eligible)return res.status(409).json({error:'Audience changed; refresh aggregate preview before sending'});
  let accepted=0,unknown=0,rejected=0,stopped:string|null=null;
  const batch=a.recipients.slice(b.offset,b.offset+MAX_BATCH);
  for(const recipient of batch){
   if(!sendOpen(process.env.VERCEL_ENV)){stopped='reminder_closed';break;}
   try{if(!await activeRecipient(db,recipient)){stopped='audience_changed';break;}}
   catch{stopped='active_recheck_unavailable';break;}
   if(!sendOpen(process.env.VERCEL_ENV)){stopped='reminder_closed';break;}
   let result:ProviderResult;
   try{result=await sender(recipient.email);}catch{result={state:'unknown',reason:'provider_unconfirmed'};}
   if(result.state==='accepted'){accepted++;if(accepted<batch.length)await pause();continue;}
   if(result.state==='unknown')unknown++;
   if(result.state==='rejected')rejected++;
   stopped=result.reason||result.state;break;
  }
  // Accepted includes the provider's acknowledgement of an immutable replay.
  // Never assert a new delivery, reading, or sum across repeat/catch-up passes.
  const nextOffset=b.offset+accepted;
  return res.status(200).json({...common,offset:b.offset,accepted,unknown,rejected,nextOffset,complete:nextOffset===a.eligible&&!stopped,stopped});
 }catch{return res.status(503).json({error:'Verified audience unavailable. Nothing further was queued.'});}
}
