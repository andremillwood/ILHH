import type { SupabaseClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { canManageNye, canCorrectNyeContact, type NyeActor } from './nye-staff-access.js';
import { applyGuestLookup, parseGuestLookup } from './nye-guest-lookup.js';
import { newYearsEve } from '../../src/shared/holiday-events.js';

const entrySchema=z.object({
  requestId:z.string().uuid(),guestId:z.string().uuid().nullable(),paidReservationId:z.string().uuid().optional(),headcount:z.number().int().min(1).max(20),
  expectedAmount:z.number().int().min(0).max(40000),
  paymentMethod:z.enum(['cash','card','transfer','other']).nullable(),
  optIn:z.boolean(),email:z.string().trim().email().max(254).optional(),
}).strict().superRefine((v,ctx)=>{
  if(v.paidReservationId&&(v.guestId||v.headcount>6||v.expectedAmount!==v.headcount*2000))ctx.addIssue({code:'custom',message:'Paid priority must be paid at gate and separate from complimentary RSVP'});
  if(v.guestId&&v.headcount>6)ctx.addIssue({code:'custom',message:'RSVP party limit'});
  if(v.optIn!==Boolean(v.email))ctx.addIssue({code:'custom',message:'Explicit consent required'});
  if((v.expectedAmount===0)!==(v.paymentMethod===null))ctx.addIssue({code:'custom',message:'Confirm payment method'});
});

export async function nyeGateAdmin(req:VercelRequest,res:VercelResponse,db:SupabaseClient,actor:NyeActor|null) {
  res.setHeader('Cache-Control','private, no-store');
  if(!actor||!canManageNye(actor))return res.status(403).json({error:'Verified NYE staff access required.'});
  try{
    const {data:event,error:eventError}=await db.from('events').select('id,event_date').eq('id',newYearsEve.id).maybeSingle();
    if(eventError||event?.event_date!==newYearsEve.date)throw Error('Event unavailable');
    if(req.method==='GET'&&req.query.action==='emails'){
      if(!canCorrectNyeContact(actor))return res.status(403).json({error:'Owner access required.'});
      // Explicit opt-in records only. Do not create memberships or issue marketing mail.
      const {data,error}=await db.from('nye_gate_email_optins').select('email,consented_at,consent_version').order('consented_at',{ascending:true}).limit(5000);
      if(error||!data||data.length===5000)throw Error('Export unavailable');
      const unique=Array.from(new Map([...data].reverse().map(row=>[row.email,row])).values());
      return res.status(200).json({subscribers:unique});
    }
    if(req.method==='GET'){
      const [summary,recent,capacity]=await Promise.all([
        db.rpc('nye_gate_summary'),db.from('nye_gate_entries').select('request_id,guest_id,headcount,admission_kind,amount_jmd,payment_method,recorded_at').order('recorded_at',{ascending:false}).limit(12),
        db.rpc('nye_guest_capacity'),
      ]);
      if(summary.error||!Array.isArray(summary.data)||summary.data.length!==1||recent.error||capacity.error||!Array.isArray(capacity.data)||capacity.data.length!==1)throw Error('Gate unavailable');
      const paid=await db.rpc('nye_paid_priority_capacity');
      const paidRow=!paid.error&&Array.isArray(paid.data)&&paid.data.length===1?paid.data[0]:null;
      const paidState=paidRow&&['open','full','waiting','closed'].includes(paidRow.state)&&Number.isInteger(paidRow.reserved_people)&&Number.isInteger(paidRow.reservations)&&typeof paidRow.priority_open==='boolean'&&(paidRow.state!=='closed'||paidRow.reserved_people>0)?paidRow:null;
      const recentRows=recent.data||[];
      const recentIds=recentRows.map(r=>r.request_id);
      let links=new Set<string>();
      if(paidState&&recentIds.length){
        const linked=await db.from('nye_paid_priority_admissions').select('request_id').in('request_id',recentIds);
        if(!linked.error&&linked.data)links=new Set(linked.data.map(r=>r.request_id));
      }
      return res.status(200).json({summary:summary.data[0],recent:paidState?recentRows.map(r=>({...r,paid_priority:links.has(r.request_id)})):recentRows,bookedPeople:capacity.data[0].attendees,canExport:canCorrectNyeContact(actor),...(paidState?{paidPriority:{reservedPeople:paidState.reserved_people,reservations:paidState.reservations,priorityOpen:paidState.priority_open}}:{})});
    }
    if(req.method==='POST'&&req.body?.action==='search_paid'){
      const lookup=parseGuestLookup(req.body.query);
      if(!lookup)return res.status(400).json({error:'Enter a name, complete email or priority RSVP code.'});
      const base=db.from('nye_paid_priority_reservations').select('id,name,party_size').eq('event_id',newYearsEve.id);
      const {data,error}=await applyGuestLookup(base,lookup).order('name',{ascending:true}).limit(30);
      if(error||!data)throw Error('Paid priority search unavailable');
      const ids=data.map(row=>row.id);const counts=new Map<string,number>();
      if(ids.length){
        const records=await db.from('nye_paid_priority_admissions').select('reservation_id,nye_gate_entries(headcount)').in('reservation_id',ids).limit(180);
        if(records.error||!records.data)throw Error('Paid priority status unavailable');
        for(const row of records.data){const linked=row.nye_gate_entries as unknown as {headcount:number}|{headcount:number}[]|null;const headcount=Array.isArray(linked)?linked[0]?.headcount:linked?.headcount;if(!Number.isInteger(headcount))throw Error('Paid priority receipt unavailable');counts.set(row.reservation_id,(counts.get(row.reservation_id)||0)+Number(headcount));}
      }
      return res.status(200).json({reservations:data.map(row=>({id:row.id,name:row.name,partySize:row.party_size,admitted:counts.get(row.id)||0}))});
    }
    if(req.method==='POST'&&req.body?.action==='search'){
      const lookup=parseGuestLookup(req.body.query);
      if(!lookup)return res.status(400).json({error:'Enter a name, complete email or confirmation code.'});
      const base=db.from('event_guest_list_entries').select('id,name,party_size').eq('event_id',newYearsEve.id).is('cancelled_at',null);
      const {data,error}=await applyGuestLookup(base,lookup).order('name',{ascending:true}).limit(30);
      if(error||!data)throw Error('Search unavailable');
      const ids=data.map(row=>row.id);const counts=new Map<string,number>();
      if(ids.length){
        const records=await db.from('nye_gate_entries').select('guest_id,headcount').in('guest_id',ids).limit(180);
        if(records.error||!records.data)throw Error('Check-in status unavailable');
        for(const row of records.data)counts.set(row.guest_id,(counts.get(row.guest_id)||0)+row.headcount);
      }
      return res.status(200).json({reservations:data.map(row=>({id:row.id,name:row.name,partySize:row.party_size,admitted:counts.get(row.id)||0}))});
    }
    if(req.method==='POST'){
      const parsed=entrySchema.safeParse(req.body);
      if(!parsed.success)return res.status(400).json({error:'Check the headcount, payment and email consent.'});
      const b=parsed.data;
      const {data,error}=await db.rpc(b.paidReservationId?'record_nye_paid_priority_entry':'record_nye_gate_entry',{
        p_request_id:b.requestId,...(b.paidReservationId?{p_reservation_id:b.paidReservationId}:{p_guest_id:b.guestId}),p_headcount:b.headcount,p_expected_amount:b.expectedAmount,
        p_payment_method:b.paymentMethod,p_actor_id:actor.id,p_opt_in_email:b.optIn?b.email?.toLowerCase():null,
      });
      if(error||!Array.isArray(data)||data.length!==1)throw Error('Admission status unknown');
      const row=data[0];
      if(['recorded','already_recorded'].includes(row.outcome))return res.status(200).json({receipt:{id:row.entry_id,headcount:row.headcount,kind:row.admission_kind,amountJmd:row.amount_jmd}});
      const errors:Record<string,string>={closed:'Gate is closed. Entry recording opens at 9 p.m. on Dec 31.',not_found:'RSVP no longer active.',party_limit:'This entry exceeds the remaining RSVP party size. Search again.',price_changed:'The gate price changed. Refresh and confirm the correct amount.',conflict:'Request already used. Refresh before recording another entry.',invalid:'Invalid entry.'};
      return res.status(409).json({error:errors[row.outcome]||'Entry not recorded. Refresh and review.',outcome:row.outcome});
    }
    return res.status(405).json({error:'Method not allowed.'});
  }catch{return res.status(503).json({error:'Gate service unavailable. Verify before admitting anyone or retrying with a new entry.'});}
}
