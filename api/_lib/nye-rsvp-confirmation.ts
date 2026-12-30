import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { newYearsEve } from '../../src/shared/holiday-events.js';
import { emailSenders, sendBrandedEmail } from './email.js';

// The existing guest update covered 27 confirmed recipients before this transition.
export const CONFIRMATION_START = Date.parse('2026-12-30T01:14:39Z');
export const CONFIRMATION_END = Date.parse('2027-01-01T03:00:00Z'); // admission deadline, 10 p.m. Jamaica
export const RECEIPT_TABLE = 'nye_rsvp_confirmation_receipts';
const RETRY_WINDOW = 23 * 60 * 60 * 1000;
const OWNER = 'andremillwood@gmail.com';
const MAX_ROWS = 100;
const MAX_BATCH = 5;
const guestSchema = z.object({id:z.string().uuid(),name:z.string().min(2).max(100),email:z.string().email().max(254),created_at:z.string(),edited_at:z.string().nullable().optional(),party_size:z.number().int().min(1).max(6).default(1)});
type Guest = z.input<typeof guestSchema>;
export type MailStatus = 'accepted' | 'accepted_unrecorded' | 'pending' | 'unavailable' | 'outside_window';
type Message = Parameters<typeof sendBrandedEmail>[0];
type Sender = (message: Message) => Promise<Awaited<ReturnType<typeof sendBrandedEmail>>>;
export function receiptKey(id:string) { return createHash('sha256').update('ilhh-2026-nye-confirmation/'+id).digest('hex'); }
export function recentGuest(row:Guest, now=Date.now(), env=process.env.VERCEL_ENV) {
  const created=Date.parse(row.created_at);
  return env==='production' && now>=CONFIRMATION_START && now<CONFIRMATION_END &&
      !row.edited_at && Number.isFinite(created) && created>=CONFIRMATION_START && created<=now && now-created<RETRY_WINDOW &&
      !/@(?:example\.(?:com|net|org)|localhost)$|\.(?:test|invalid|localhost)$/i.test(row.email);
}
export function confirmationMessage(row:Guest):Message {
  const partySize=row.party_size??1;
  return {
    to:row.email, from:emailSenders.events, replyTo:OWNER,
    subject:'Your NYE RSVP is confirmed | I Luv Hip Hop',
    preview:'Your reservation is confirmed. Save your confirmation code for the door.',
    eyebrow:'Great Gatsby Masquerade', title:'Your spot is reserved!',
    intro:'Thank you for RSVPing! Join us for the Great Gatsby Masquerade at Dulcé Lounge on Thursday, December 31. Enjoy complimentary Monymusk drinks on entry. Free admission before 10 p.m. with your confirmed RSVP; J$2,000 at the gate otherwise. ' + (partySize===1?'One spot per confirmed RSVP.':`Your confirmation covers ${partySize} people. Arrive together with this code. The J$2,000 gate charge is per person after the free-entry deadline. This is not a table reservation.`),
    sections:[{title:'Your reservation',rows:[['Guest',row.name],['Confirmation code',row.id],...(partySize>1?[['Party size',String(partySize)] as [string,string]]:[]),['Date and time','December 31, 9 p.m.–2 a.m. Jamaica time'],['Venue','Dulcé Lounge, 22 Barbican Road'],['Tables','Limited. Reply to reserve a table before the event.']]}],
    action:{label:'View event and invite a friend',url:'https://ilovehiphopja.com/new-years-eve#guest-list'},
    footerNote:'18 years or older. Drink responsibly. See you on the dance floor! The I Luv Hip Hop Team.',
    idempotencyKey:'ilhh-nye-rsvp-confirmation/'+receiptKey(row.id),signal:AbortSignal.timeout(4500),redactProviderErrors:true,
  };
}
async function checkReceipt(db:SupabaseClient,key:string) {
  const {data,error}=await db.from(RECEIPT_TABLE).select('receipt_key').eq('event_id',newYearsEve.id)
      .eq('receipt_key',key).limit(1).abortSignal(AbortSignal.timeout(2000));
  if(error) throw Error('Receipt lookup unavailable');
  return Boolean(data?.length);
}
export async function confirmGuestEmail(db:SupabaseClient,row:Guest,sender:Sender=sendBrandedEmail):Promise<MailStatus> {
  // No sensitive values in receipts, public analytics cannot submit this event type.
  try {
    if(process.env.VERCEL_ENV!=='production') return 'outside_window';
    const parsed=guestSchema.safeParse(row);
    if(!parsed.success) return 'unavailable';
    // A prior receipt remains historical proof, but does not prove mail to corrected contact details.
    if(row.edited_at) return 'outside_window';
    const key=receiptKey(row.id);
    try { if(await checkReceipt(db,key)) return 'accepted'; }
    catch { console.warn('NYE confirmation receipt lookup unavailable'); return 'pending'; }
    if(!recentGuest(row)) return 'outside_window';
    const {data: current,error: currentError}=await db.from('event_guest_list_entries')
      .select('id,name,email,created_at,edited_at,party_size').eq('event_id',newYearsEve.id).eq('id',row.id)
      .is('cancelled_at',null).is('edited_at',null).maybeSingle();
    if(currentError||!current||current.email!==row.email||current.name!==row.name||(current.party_size??1)!==(row.party_size??1)||!recentGuest(current)) return 'pending';
    const result=await sender(confirmationMessage(row));
    if(result.skipped || result.error || typeof result.data?.id!=='string' || !result.data.id || result.data.id.length>200) return 'pending';
    try {
      const {error}=await db.from(RECEIPT_TABLE).insert({receipt_key:key,event_id:newYearsEve.id,provider_message_id:result.data.id}).abortSignal(AbortSignal.timeout(2000));
      if(error && !(await checkReceipt(db,key))) throw Error('Receipt write unavailable');
      return 'accepted';
    } catch {
      // The provider accepted the message; its immutable key blocks replays inside 23h.
      console.warn('NYE confirmation receipt write unavailable');
      return 'accepted_unrecorded';
    }
  } catch { return 'pending'; }
}
export async function notifyNyeGuest(db:SupabaseClient,code:string):Promise<MailStatus> {
  if(process.env.VERCEL_ENV!=='production') return 'outside_window';
  try {
    const {data,error}=await db.from('event_guest_list_entries').select('id,name,email,created_at,edited_at,party_size')
      .eq('event_id',newYearsEve.id).eq('id',code).is('cancelled_at',null).abortSignal(AbortSignal.timeout(2000)).maybeSingle();
    if(error || !data) return 'pending';
    return await confirmGuestEmail(db,data);
  } catch {return 'pending';}
}

// Small bounded owner-only recovery, using the same immutable message/key as the automatic path.
export async function confirmationAdmin(req:VercelRequest,res:VercelResponse,db:SupabaseClient,actor:string|null,verified:boolean,sender:Sender=sendBrandedEmail) {
  res.setHeader('Cache-Control','private, no-store');
  if(actor?.toLowerCase()!==OWNER || !verified) return res.status(403).json({error:'Owner access required'});
  if(process.env.VERCEL_ENV!=='production') return res.status(410).json({error:'Production only'});
  if(req.method!=='GET'&&req.method!=='POST') return res.status(405).json({error:'Method not allowed'});
  try {
    const {data:event,error:eventError}=await db.from('events').select('id,event_date').eq('id',newYearsEve.id).maybeSingle();
    if(eventError||event?.event_date!==newYearsEve.date) {console.warn('NYE confirmation event verification unavailable');throw Error('Event unavailable');}
    const {data, count, error}=await db.from('event_guest_list_entries').select('id,name,email,created_at,edited_at,party_size',{count:'exact'})
      .eq('event_id',newYearsEve.id).is('cancelled_at',null).gte('created_at',new Date(CONFIRMATION_START).toISOString()).order('created_at',{ascending:true}).limit(MAX_ROWS+1);
    if(error||!data||count==null||count!==data.length||count>MAX_ROWS) {console.warn('NYE confirmation audience verification unavailable'); throw Error('Incomplete audience');}
    const parsed=z.array(guestSchema).safeParse(data);if(!parsed.success) throw Error('Invalid audience');
    const rows=parsed.data;
    const {data:receipts,error:receiptError}=await db.from(RECEIPT_TABLE).select('receipt_key').eq('event_id',newYearsEve.id)
      .gte('accepted_at',new Date(CONFIRMATION_START).toISOString()).limit(MAX_ROWS*4);
    if(receiptError||!receipts||receipts.length>=MAX_ROWS*4) {
      console.warn('NYE confirmation receipt tracking unavailable');
      if(req.method==='GET') return res.status(200).json({total:rows.length,accepted:null,pending:rows.filter(r=>recentGuest(r)).length,review:rows.filter(r=>!recentGuest(r)).length,receiptTracking:false});
      // No unbounded recovery or claim of accepted sums without the durable receipt store.
      return res.status(503).json({error:'Receipt tracking unavailable; review provider status before recovery.'});
    }
    const accepted=new Set(receipts.map(r=>r.receipt_key));
    const missing=rows.filter(r=>Boolean(r.edited_at)||!accepted.has(receiptKey(r.id)));
    const eligible=missing.filter(r=>recentGuest(r));
    if(req.method==='GET') return res.status(200).json({total:rows.length,accepted:rows.length-missing.length,pending:eligible.length,review:missing.length-eligible.length});
    if(req.body?.confirm!==true) return res.status(400).json({error:'Confirm retry of outstanding recent confirmations'});
    let recovered=0;
    for(const row of eligible.slice(0,MAX_BATCH)) {
      if(await confirmGuestEmail(db,row,sender)!=='accepted') break;
      recovered++;
      await new Promise(resolve=>setTimeout(resolve,650));
    }
    return res.status(200).json({recovered,remaining:missing.length-recovered});
  } catch {return res.status(503).json({error:'Confirmation status unavailable. No further email queued.'});}
}
