import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { newYearsEve } from '../../src/shared/holiday-events.js';
import { canManageNye } from './nye-staff-access.js';
import { emailSenders, sendBrandedEmail } from './email.js';

const OWNER_REPLY = 'andremillwood@gmail.com';
const TABLE_CUTOFF = Date.parse('2027-01-01T02:00:00Z'); // 9 p.m. Jamaica
const RETRY_WINDOW = 23 * 60 * 60 * 1000;
const guestSchema = z.object({id:z.string().uuid(),name:z.string().min(2).max(100),email:z.string().email().max(254)});
const bookingSchema = z.object({revision:z.number().int().min(1).max(100),party_size:z.number().int().min(1).max(100),confirmed_at:z.string(),first_attempt_at:z.string(),accepted_at:z.string().nullable()});
const actionSchema = z.discriminatedUnion('action', [
  z.object({action:z.literal('status'),guestId:z.string().uuid()}).strict(),
  z.object({action:z.literal('confirm'),guestId:z.string().uuid(),partySize:z.number().int().min(1).max(100),expectedRevision:z.number().int().min(0).max(100),availabilityConfirmed:z.literal(true)}).strict(),
  z.object({action:z.literal('retry'),guestId:z.string().uuid(),partySize:z.number().int().min(1).max(100),expectedRevision:z.number().int().min(1).max(100)}).strict(),
]);
type Actor = {id:string; email?:string|null; email_confirmed_at?:string|null};
type Guest = z.infer<typeof guestSchema>;
type Booking = z.infer<typeof bookingSchema>;
type Sender = typeof sendBrandedEmail;

export function canManageNyeTables(actor:Actor|null) {
  return canManageNye(actor);
}
const invalidRecipient = (email:string) => /@(?:example\.(?:com|net|org)|localhost)$|\.(?:test|invalid|localhost)$/i.test(email);
export function publicBooking(booking:Booking|null, now=Date.now()) {
  if(!booking) return null;
  const first=Date.parse(booking.first_attempt_at);
  return {revision:booking.revision,partySize:booking.party_size,confirmedAt:booking.confirmed_at,
    emailStatus:booking.accepted_at?'accepted':Number.isFinite(first)&&now>=first&&now-first<RETRY_WINDOW&&now<TABLE_CUTOFF?'pending':'review'};
}

export function tableConfirmationMessage(guest:Guest, booking:Booking):Parameters<Sender>[0] {
  const key=createHash('sha256').update('ilhh-nye-table/'+guest.id+'/'+booking.revision).digest('hex');
  const revised=booking.revision>1;
  return {
    to:guest.email, from:emailSenders.events, replyTo:OWNER_REPLY,
    subject:revised?'Updated NYE table reservation | I Luv Hip Hop':'Your NYE table is reserved | I Luv Hip Hop',
    preview:revised?'Your confirmed table reservation has been updated.':'Your table reservation is confirmed.',
    eyebrow:'Great Gatsby Masquerade', title:revised?'Your table reservation has changed':'Your table is reserved!',
    intro:revised?'Your confirmed table party size has been updated. Please use the latest details below.':'We look forward to welcoming you to the Great Gatsby Masquerade. Your table has been confirmed by our team.',
    sections:[{title:'Your table reservation',rows:[['Reserved for',guest.name],['Party size',booking.party_size+' person'+(booking.party_size===1?'':'s')],['Reservation reference',guest.id],['Date and time','Thursday, December 31, 2026 · 9 p.m.–2 a.m. Jamaica time'],['Venue','Dulcé Lounge, 22 Barbican Road']]}],
    action:{label:'View event details',url:'https://ilovehiphopja.com/new-years-eve'},
    footerNote:'This confirms your table, not payment or extra event admission. Each guest must have their own confirmed RSVP for free entry before 10 p.m.; J$2,000 at the gate otherwise. Reply to arrange any changes. 18 years or older. Drink responsibly. The I Luv Hip Hop Team.',
    idempotencyKey:'ilhh-nye-table/'+key,signal:AbortSignal.timeout(4500),redactProviderErrors:true,
  };
}
function rpcBooking(payload:Record<string,unknown>) {
  const parsed=bookingSchema.safeParse({revision:payload.booking_revision,party_size:payload.booking_party_size,confirmed_at:payload.booking_confirmed_at,first_attempt_at:payload.booking_first_attempt_at,accepted_at:payload.booking_accepted_at});
  return parsed.success?parsed.data:null;
}
export async function tableReservationsAdmin(req:VercelRequest,res:VercelResponse,db:SupabaseClient,actor:Actor|null,sender:Sender=sendBrandedEmail) {
  res.setHeader('Cache-Control','private, no-store');
  if(!canManageNyeTables(actor)) return res.status(403).json({error:'Verified event administrator required'});
  if(process.env.VERCEL_ENV!=='production') return res.status(410).json({error:'Table management is available only in production.'});
  // Keep private gate/reservation references out of URL and access logs, even for reads.
  if(req.method!=='POST') return res.status(405).json({error:'Method not allowed'});
  const action=actionSchema.safeParse(req.body);
  if(!action.success) return res.status(400).json({error:'Select a confirmed RSVP and a valid party size (1–100).'});
  const id=action.data.guestId;
  try {
    const {data:event,error:eventError}=await db.from('events').select('id,event_date').eq('id',newYearsEve.id).maybeSingle();
    if(eventError||event?.event_date!==newYearsEve.date) throw Error('Event unavailable');
    const {data:guestData,error:guestError}=await db.from('event_guest_list_entries').select('id,name,email').eq('event_id',newYearsEve.id).eq('id',id).is('cancelled_at',null).maybeSingle();
    if(guestError) throw Error('Guest unavailable');
    if(!guestData) return res.status(404).json({error:'No confirmed NYE RSVP found.'});
    const guest=guestSchema.safeParse(guestData);
    if(!guest.success) throw Error('Invalid guest');
    if(action.data.action==='status') {
      const {data,error}=await db.from('nye_table_reservations').select('revision,party_size,confirmed_at,first_attempt_at,accepted_at').eq('guest_id',id).eq('event_id',newYearsEve.id).order('revision',{ascending:false}).limit(1).maybeSingle();
      if(error) throw Error('Table ledger unavailable');
      const parsed=data?bookingSchema.safeParse(data):null;
      if(parsed&&!parsed.success) throw Error('Table data unavailable');
      return res.status(200).json({booking:publicBooking(parsed?.success?parsed.data:null),closed:Date.now()>=TABLE_CUTOFF});
    }
    if(!actor) return res.status(400).json({error:'Invalid table request.'});
    if(invalidRecipient(guest.data.email)) return res.status(409).json({error:'No deliverable guest address. Review this RSVP before confirming a table.'});
    const a=action.data;
    if(Date.now()>=TABLE_CUTOFF) return res.status(409).json({error:'Table confirmation is closed.'});
    const {data,error}=await db.rpc('prepare_nye_table_reservation',{
      p_guest_id:id,p_expected_revision:a.expectedRevision,p_party_size:a.partySize,p_actor_id:actor.id,
      p_action:a.action,p_availability_confirmed:a.action==='confirm'&&a.availabilityConfirmed
    });
    if(error||!Array.isArray(data)||data.length!==1) throw Error('Table ledger unavailable');
    const row=data[0] as Record<string,unknown>;
    const booking=rpcBooking(row);
    if(row.outcome==='already_accepted'&&booking) return res.status(200).json({booking:publicBooking(booking)});
    if(row.outcome==='not_found') return res.status(404).json({error:'No confirmed NYE RSVP found.'});
    if(row.outcome!=='send'||!booking) return res.status(409).json({booking:publicBooking(booking),error:row.outcome==='stale'?'Reservation changed. Refresh before confirming again.':row.outcome==='pending_retry'?'Table confirmed; email pending. Retry or verify before changing the party size.':row.outcome==='review'?'Email requires manual review. Do not resend blindly.':row.outcome==='closed'?'Table confirmation is closed.':'No table confirmation was changed.'});
    // Booking is durable before contacting provider. A failed/uncertain send leaves the booking confirmed separately.
    const state=publicBooking(booking);
    if(!state||state.emailStatus!=='pending'||Date.now()>=TABLE_CUTOFF) return res.status(200).json({booking:state});
    try {
      const {data:latestGuest,error:latestError}=await db.from('event_guest_list_entries').select('id,name,email')
        .eq('event_id',newYearsEve.id).eq('id',id).is('cancelled_at',null).maybeSingle();
      const current=guestSchema.safeParse(latestGuest);
      if(latestError||!current.success||invalidRecipient(current.data.email)) return res.status(409).json({booking:state,error:'Guest record requires review. No confirmation sent.'});
      const result=await sender(tableConfirmationMessage(current.data,booking));
      const providerId=result.data?.id;
      if(result.skipped||result.error||typeof providerId!=='string'||providerId.length<1||providerId.length>200) return res.status(200).json({booking:state});
      const {data:receipt,error:receiptError}=await db.rpc('accept_nye_table_reservation_email',{
        p_guest_id:id,p_revision:booking.revision,p_provider_message_id:providerId
      });
      const acceptedAt=Array.isArray(receipt)&&receipt.length===1?receipt[0]?.receipt_accepted_at:null;
      if(receiptError||typeof acceptedAt!=='string'||!Number.isFinite(Date.parse(acceptedAt))) return res.status(200).json({booking:state});
      return res.status(200).json({booking:publicBooking({...booking,accepted_at:acceptedAt})});
    } catch { return res.status(200).json({booking:state}); }
  } catch {return res.status(503).json({error:'Table reservation service unavailable. Refresh and verify its state before retrying.'});}
}
