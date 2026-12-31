import type { SupabaseClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { newYearsEve } from '../../src/shared/holiday-events.js';
import { applyGuestLookup, parseGuestLookup } from './nye-guest-lookup.js';
import { canManageNye, canCorrectNyeContact, canExportNyeRsvp, type NyeActor } from './nye-staff-access.js';

const common={guestId:z.string().uuid(),expectedRevision:z.number().int().min(1).max(100000)};
const editName=z.string().trim().min(2).max(100).refine(v=>!/[\u0000-\u001f\u007f-\u009f]/.test(v));
const actionSchema=z.discriminatedUnion('action',[
    z.object({action:z.literal('edit'),...common,name:editName,correctedEmail:z.string().trim().email().max(254).optional(),contactCorrectionConfirmed:z.literal(true).optional()}).strict(),
    z.object({action:z.literal('cancel'),...common,confirmed:z.literal(true),tableReconciliationConfirmed:z.literal(true)}).strict(),
]);
export async function nyeRsvpManagement(req:VercelRequest,res:VercelResponse,db:SupabaseClient,actor:NyeActor|null) {
    res.setHeader('Cache-Control','private, no-store');
    if(!canManageNye(actor)) return res.status(403).json({error:'Verified NYE event staff access required'});
    if(req.method!=='GET'&&req.method!=='POST'&&req.method!=='PUT') return res.status(405).json({error:'Method not allowed'});
    try {
        const {data:event,error:eventError}=await db.from('events').select('id,event_date').eq('id',newYearsEve.id).maybeSingle();
        if(eventError||event?.event_date!==newYearsEve.date) throw Error('Event unavailable');
        if(req.method==='GET'||req.method==='POST'){
            const lookup=req.method==='POST'?parseGuestLookup(req.body?.query):null;
            if(req.method==='POST'&&!lookup) return res.status(400).json({error:'Enter a name, email or confirmation code.'});
            const base=db.from('event_guest_list_entries')
                .select('id,name,created_at,revision,edited_at,party_size',{count:'exact'})
                .eq('event_id',newYearsEve.id).is('cancelled_at',null);
            const query=lookup?applyGuestLookup(base,lookup):base;
            const {data,count,error}=await query.order('created_at',{ascending:true}).limit(100);
            if(error||count===null) throw Error('Guest list unavailable');
            // No guest email or original request key is returned.
            const capacity = lookup ? null : await db.rpc('nye_guest_capacity');
            const attendeeTotal=capacity&&!capacity.error&&Array.isArray(capacity.data)&&Number.isInteger(capacity.data[0]?.attendees)?capacity.data[0].attendees:null;
            return res.status(200).json({reservations:data||[],total:count,attendeeTotal,canCorrectContact:canCorrectNyeContact(actor),canExportRsvp:canExportNyeRsvp(actor)});
        }
        const parsed=actionSchema.safeParse(req.body);
        if(!parsed.success||!actor) return res.status(400).json({error:'Invalid reservation revision or correction'});
        const change=parsed.data;
        if(change.action==='edit'&&change.correctedEmail!==undefined&&(!canCorrectNyeContact(actor)||!change.contactCorrectionConfirmed)){
            return res.status(403).json({error:'Only the owner may explicitly confirm a contact correction.'});
        }
        const {data,error}=await db.rpc('manage_nye_rsvp_revision',{
            p_guest_id:change.guestId,p_expected_revision:change.expectedRevision,p_actor_id:actor.id,
            p_action:change.action,p_name:change.action==='edit'?change.name:null,
            p_email:change.action==='edit'?change.correctedEmail??null:null,
            p_table_reconciliation_confirmed:change.action==='cancel'&&change.tableReconciliationConfirmed,
        });
        if(error||!Array.isArray(data)||data.length!==1) throw Error('Reservation revision unavailable');
        const outcome=String(data[0]?.outcome||'');
        if(outcome==='changed'||outcome==='already_current'||outcome==='cancelled') return res.status(200).json({outcome});
        if(outcome==='not_found') return res.status(404).json({error:'No active confirmed NYE RSVP found.'});
        if(outcome==='duplicate_email') return res.status(409).json({error:'That email is already attached to an NYE reservation. Review the existing record.'});
        if(outcome==='table_exists') return res.status(409).json({error:'A table is already attached. Review its confirmation with the owner before correcting guest details.'});
        if(outcome==='closed') return res.status(409).json({error:'The event management window has closed.'});
        return res.status(409).json({error:'Reservation changed or is no longer confirmed. Refresh and review before retrying.'});
    } catch {return res.status(503).json({error:'Reservation service unavailable. Refresh and verify before retrying.'});}
}
