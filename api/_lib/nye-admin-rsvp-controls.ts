import type { VercelRequest,VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { canCorrectNyeContact,canExportNyeRsvp,type NyeActor } from './nye-staff-access.js';
const cutoff=z.string().datetime({offset:true});
const action=z.discriminatedUnion('action',[
 z.object({action:z.literal('configure'),expectedLimit:z.number().int().min(0).max(5000),expectedEnabled:z.boolean(),expectedCutoff:cutoff.nullable(),limit:z.number().int().min(1).max(5000),enabled:z.boolean(),cutoff,confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal('add'),name:z.string().trim().min(2).max(100).refine(v=>!/[\u0000-\u001f\u007f-\u009f]/.test(v)),email:z.string().trim().email().max(254),partySize:z.number().int().min(1).max(6),requestKey:z.string().uuid(),confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal('export')}).strict(),
 z.object({action:z.literal('export_paid')}).strict(),
]);
const printRow=z.object({name:z.string().min(2).max(100),partySize:z.number().int().min(1).max(6)}).strict();
const snapshot=z.object({guest_limit:z.number().int().min(0).max(5000),guest_list_enabled:z.boolean(),guest_list_closes_at:cutoff.nullable(),attendees:z.number().int().nonnegative(),reservations:z.number().int().nonnegative(),as_of:cutoff,print_rows:z.array(printRow).max(5000).nullable()});
const one=(rows:unknown)=>Array.isArray(rows)&&rows.length===1?rows[0]:null;
export async function nyeAdminRsvpControls(req:VercelRequest,res:VercelResponse,db:SupabaseClient,actor:NyeActor|null){
 res.setHeader('Cache-Control','private, no-store');
 if(!actor||!canExportNyeRsvp(actor))return res.status(403).json({error:'Verified event owner or approved NYE export staff access required'});
 if(req.method!=='GET'&&req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 try {
  const body=req.method==='POST'?action.safeParse(req.body):null;
  if(body&&!body.success)return res.status(400).json({error:'Invalid or unconfirmed RSVP action.'});
  const change=body?.success?body.data:null;
  if(!canCorrectNyeContact(actor)&&change?.action!=='export'&&change?.action!=='export_paid')return res.status(403).json({error:'Verified event owner access required for settings and manual entries'});
  if(change?.action==='export_paid'){
   const {data,error}=await db.rpc('nye_paid_priority_print_snapshot');
   const parsed=z.object({as_of:cutoff,reservations:z.number().int().nonnegative(),attendees:z.number().int().nonnegative(),print_rows:z.array(printRow).max(100)}).safeParse(one(data));
   if(error||!parsed.success)throw Error('Paid priority list unavailable');
   const s=parsed.data;
   if(s.print_rows.length!==s.reservations||s.print_rows.reduce((a,r)=>a+r.partySize,0)!==s.attendees||s.attendees>100)throw Error('Incomplete paid list');
   return res.status(200).json({asOf:s.as_of,reservations:s.reservations,attendees:s.attendees,rows:s.print_rows});
  }
  if(!change||change.action==='export'){
   const printing=change?.action==='export';
   const {data,error}=await db.rpc('nye_rsvp_admin_snapshot',{p_include_print:printing});
   const parsed=snapshot.safeParse(one(data));
   if(error||!parsed.success)throw Error('Snapshot unavailable');
   const s=parsed.data;
   if(printing){
    if(!s.print_rows||s.print_rows.length!==s.reservations||s.print_rows.reduce((a,r)=>a+r.partySize,0)!==s.attendees)throw Error('Incomplete list');
    return res.status(200).json({asOf:s.as_of,reservations:s.reservations,attendees:s.attendees,rows:s.print_rows});
   }
   let primaryLimit:number|undefined;
   if(s.guest_limit>100){
    const limits=await db.rpc('nye_primary_rsvp_limits');
    const approved=z.object({primary_limit:z.literal(100),people_limit:z.literal(150),cutoff}).safeParse(one(limits.data));
    if(limits.error||!approved.success||s.guest_limit!==approved.data.people_limit||!s.guest_list_closes_at||Date.parse(s.guest_list_closes_at)>Date.parse(approved.data.cutoff))throw Error('Approved dual capacity unavailable');
    primaryLimit=approved.data.primary_limit;
   }
   return res.status(200).json({limit:s.guest_limit,enabled:s.guest_list_enabled,cutoff:s.guest_list_closes_at,attendees:s.attendees,reservations:s.reservations,asOf:s.as_of,...(primaryLimit?{primaryLimit}:{})});
  }
  const {data,error}=change.action==='configure'?await db.rpc('nye_admin_configure_rsvp',{p_actor_id:actor.id,p_expected_limit:change.expectedLimit,p_expected_enabled:change.expectedEnabled,p_expected_cutoff:change.expectedCutoff,p_limit:change.limit,p_enabled:change.enabled,p_cutoff:change.cutoff}):await db.rpc('nye_admin_add_rsvp',{p_actor_id:actor.id,p_request_key:change.requestKey,p_name:change.name,p_email:change.email,p_party_size:change.partySize});
  const row=one(data);
  if(error?.code==='23514'&&change.action==='configure'&&change.limit>100)return res.status(409).json({error:'The approved complimentary allocation or cutoff cannot be changed beyond its permitted limit.'});
  if(error?.code==='23505'&&change.action==='add')return res.status(409).json({error:'A reservation already uses these contact details. Search the existing RSVP lists before proceeding.'});
  if(error||!row)throw Error('Operation unavailable');
  if(change.action==='configure'&&['changed','already_current'].includes(row.outcome))return res.status(200).json({outcome:row.outcome});
  if(change.action==='add'&&row.outcome==='confirmed'&&z.string().uuid().safeParse(row.confirmation_code).success&&row.confirmed_party_size===change.partySize)return res.status(200).json({outcome:'confirmed',confirmationCode:row.confirmation_code,partySize:row.confirmed_party_size});
  const errors:Record<string,string>={stale:'Settings changed. Refresh and review before retrying.',below_booked:'Capacity cannot be lower than confirmed people.',invalid_cutoff:'To reopen, choose a future cutoff no later than 10 p.m. Jamaica.',duplicate:'A reservation already uses these details. Search the guest list before proceeding.',full:'Not enough complimentary places remain for the whole party.',closed:'The NYE complimentary management window is closed.',invalid:'Check the capacity, cutoff or guest details.'};
  if(errors[row.outcome])return res.status(row.outcome==='invalid'?400:409).json({error:errors[row.outcome]});
  throw Error('Unknown result');
 }catch{return res.status(503).json({error:'Could not verify the RSVP operation. Refresh and verify before retrying.'});}
}
