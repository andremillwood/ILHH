import test from 'node:test';
import assert from 'node:assert/strict';
import { canManageNyeTables, publicBooking, tableConfirmationMessage, tableReservationsAdmin } from '../.tmp/table-test-build/api/_lib/nye-table-reservations.js';
const actor={id:'6ddfc477-0399-4887-b9a5-4cc586e86f3a',email:'andremillwood@gmail.com',email_confirmed_at:'2026-12-01T00:00:00Z'};
const guest={id:'27ee4b69-00d8-441f-8810-f3ab40dac020',name:'Synthetic Guest',email:'guest@real-domain.com'};
const now=Date.parse('2026-12-30T01:45:00Z');
const ts=new Date(now-1000).toISOString();
const row={revision:1,party_size:4,confirmed_at:ts,first_attempt_at:ts,accepted_at:null};
const confirm={action:'confirm',guestId:guest.id,partySize:4,expectedRevision:0,availabilityConfirmed:true};
const retry={action:'retry',guestId:guest.id,partySize:4,expectedRevision:1};
const sent=async()=>({skipped:false,data:{id:'synthetic-provider'}});
function doTest(fn) {return async()=>{const old=Date.now, env=process.env.VERCEL_ENV;try{Date.now=()=>now;process.env.VERCEL_ENV='production';await fn()}finally{Date.now=old;if(env===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=env}}}
function response(){return {code:0,data:null,setHeader(){},status(c){this.code=c;return this},json(o){this.data=o;return this}}}
function mockDb({eventDate='2026-12-31',fixture=guest,booking=null,outcome='send',rpcRow=row,receiptError=false,dbError=false,cancelDuringSend=false}={}){
  const observed={rpc:[],update:[],tableReads:[]};let guestReads=0;
  return {
    observed,
    from(table) {
      let updating=false;
      const eqs={};
      return {select(fields){if(table==='nye_table_reservations'&&!updating){assert.ok(!fields.includes('provider_message_id'));observed.tableReads.push(fields)}return this},
        eq(k,v){eqs[k]=v;return this},order(){return this},limit(){return this},is(k,v){assert.ok(k==='accepted_at'||k==='cancelled_at');assert.equal(v,null);return this},
        update(data){updating=true;observed.update.push(data);return this},
        async maybeSingle(){
          if(dbError)return {data:null,error:{message:'secret'}};
          if(table==='events'){assert.equal(eqs.id,51);return{data:{id:51,event_date:eventDate},error:null}}
          if(table==='event_guest_list_entries'){assert.equal(eqs.event_id,51);assert.equal(eqs.id,guest.id);return {data:cancelDuringSend&&++guestReads>1?null:fixture,error:null}}
          assert.equal(table,'nye_table_reservations');
          assert.equal(eqs.guest_id,guest.id);assert.equal(eqs.event_id,51);
          if(updating){assert.equal(eqs.revision,rpcRow.revision);return receiptError?{data:null,error:true}:{data:{accepted_at:new Date(now).toISOString()},error:null}}
          return {data:booking,error:null};
        }
      };
    },
    async rpc(name,args){
      if(name==='accept_nye_table_reservation_email'){
        assert.equal(args.p_guest_id,guest.id);assert.equal(args.p_revision,rpcRow.revision);
        observed.update.push({provider_message_id:args.p_provider_message_id});
        return receiptError?{data:null,error:true}:{data:[{receipt_accepted_at:new Date(now).toISOString()}],error:null};
      }
      assert.equal(name,'prepare_nye_table_reservation');observed.rpc.push(args);return {data:[{outcome,booking_revision:rpcRow.revision,booking_party_size:rpcRow.party_size,booking_confirmed_at:rpcRow.confirmed_at,booking_first_attempt_at:rpcRow.first_attempt_at,booking_accepted_at:rpcRow.accepted_at}],error:null}}
  }
}
const req=(body=confirm)=>({method:'POST',query:{},body});
test('strict verified superadmins only; user-editable role and email without verification never authorize',()=>{
 assert.equal(canManageNyeTables(actor),true);
 assert.equal(canManageNyeTables({...actor,email:'frankgriz@gmail.com'}),true);
 assert.equal(canManageNyeTables({...actor,email:'staff@real-domain.com',member_role:'admin',admin_permissions:['rsvps']}),false);
 assert.equal(canManageNyeTables({...actor,email_confirmed_at:null}),false);
 assert.equal(canManageNyeTables(null),false);
});
test('single recipient and deterministic revision key; correction is distinct; no payment/admission promise',()=>{
 const m=tableConfirmationMessage(guest,row);
 assert.equal(m.to,guest.email);assert.equal(m.replyTo,'andremillwood@gmail.com');
 assert.match(m.subject,/table is reserved/i);assert.match(m.footerNote,/not payment or extra event admission/i);
 assert.ok(m.sections[0].rows.some(([k,v])=>k==='Party size'&&v==='4 persons'));
 assert.equal(tableConfirmationMessage(guest,row).idempotencyKey,m.idempotencyKey);
 const change=tableConfirmationMessage(guest,{...row,revision:2,party_size:7});
 assert.match(change.subject,/Updated/);assert.notEqual(change.idempotencyKey,m.idempotencyKey);
 assert.equal(m.redactProviderErrors,true);assert.ok(!m.idempotencyKey.includes(guest.id));
});
test('public representation never includes address/actor/provider ID, pending vs acceptance vs expired',()=>{
 const project=b=>publicBooking(b,now);
 assert.equal(project(null),null);assert.equal(project(row).emailStatus,'pending');
 assert.equal(project({...row,accepted_at:ts}).emailStatus,'accepted');
 assert.equal(project({...row,first_attempt_at:new Date(now-24*3600000).toISOString()}).emailStatus,'review');
 assert.deepEqual(Object.keys(project(row)).sort(),['confirmedAt','emailStatus','partySize','revision']);
});
test('unauthorized, preview, malformed payload, missing availability, nonexistent RSVP, wrong event/DB failure all stop email',doTest(async()=>{
 let calls=0;const sender=async()=>{calls++;return sent()};
 for(const [request,db,who,status] of [
   [req(),mockDb(),{...actor,email:'staff@real-domain.com'},403],
   [req(),mockDb(),{...actor,email_confirmed_at:null},403],
   [req({...confirm,partySize:0}),mockDb(),actor,400],
   [req({...confirm,partySize:101}),mockDb(),actor,400],
   [req({...confirm,partySize:4.4}),mockDb(),actor,400],
   [req({...confirm,availabilityConfirmed:false}),mockDb(),actor,400],
   [req({...confirm,email:'attacker@real-domain.com'}),mockDb(),actor,400],
   [req(),mockDb({fixture:null}),actor,404],
   [req(),mockDb({fixture:{...guest,email:'synthetic@example.com'}}),actor,409],
   [req(),mockDb({eventDate:'2026-12-30'}),actor,503],
   [req(),mockDb({dbError:true}),actor,503],
 ]){
   const res=response();await tableReservationsAdmin(request,res,db,who,sender);assert.equal(res.code,status);assert.equal(db.observed.rpc.length,0);
 }
 process.env.VERCEL_ENV='preview';const res=response();await tableReservationsAdmin(req(),res,mockDb(),actor,sender);assert.equal(res.code,410);
 assert.equal(calls,0);
}));
test('status is read only; confirm persists via RPC before individual send and writes receipt only after provider accepts',doTest(async()=>{
 const db=mockDb({booking:row});let calls=0;
 const sender=async(m)=>{calls++;assert.equal(db.observed.rpc.length,1);assert.equal(m.to,guest.email);assert.equal(db.observed.update.length,0);return sent()};
 let res=response();await tableReservationsAdmin(req({action:'status',guestId:guest.id}),res,db,actor,sender);
 assert.equal(res.code,200);assert.equal(res.data.booking.partySize,4);assert.equal(calls,0);
 res=response();await tableReservationsAdmin(req(),res,db,actor,sender);assert.equal(res.code,200);assert.equal(res.data.booking.emailStatus,'accepted');
 assert.deepEqual(db.observed.rpc[0],{p_guest_id:guest.id,p_expected_revision:0,p_party_size:4,p_actor_id:actor.id,p_action:'confirm',p_availability_confirmed:true});
 assert.equal(db.observed.update[0].provider_message_id,'synthetic-provider');assert.equal(calls,1);assert.ok(!JSON.stringify(res.data).includes(guest.email));
}));
test('pending/review/stale and accepted dedup never send; failed provider or receipt leave confirmed booking pending; retry uses same stable key',doTest(async()=>{
 let calls=0;const sender=async()=>{calls++;return sent()};
 for(const outcome of ['stale','pending_retry','review','closed','already_accepted']){
  const res=response();await tableReservationsAdmin(req(),res,mockDb({outcome,rpcRow:outcome==='already_accepted'?{...row,accepted_at:ts}:row}),actor,sender);
  assert.equal(res.code,outcome==='already_accepted'?200:409);
 }
 assert.equal(calls,0);
 for(const failed of [async()=>({skipped:true}),async()=>({skipped:false,error:{message:'provider'}}),async()=>{throw Error('timeout')}]) {
  const db=mockDb();const res=response();await tableReservationsAdmin(req(),res,db,actor,failed);
  assert.equal(res.code,200);assert.equal(res.data.booking.partySize,4);assert.equal(res.data.booking.emailStatus,'pending');assert.equal(db.observed.update.length,0);
 }
 const keys=[];const capture=async m=>{keys.push(m.idempotencyKey);return sent()};
 const res=response();await tableReservationsAdmin(req(),res,mockDb({receiptError:true}),actor,capture);assert.equal(res.data.booking.emailStatus,'pending');
 const newRes=response();await tableReservationsAdmin(req(retry),newRes,mockDb(),actor,capture);assert.equal(newRes.data.booking.emailStatus,'accepted');assert.equal(keys[0],keys[1]);
}));

test('cancelled after ledger prepare prevents email and preserves booking state',doTest(async()=>{let calls=0;const res=response();await tableReservationsAdmin(req(),res,mockDb({cancelDuringSend:true}),actor,async()=>{calls++;return sent()});assert.equal(res.code,409);assert.equal(calls,0);}));
