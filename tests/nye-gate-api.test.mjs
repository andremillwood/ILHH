import test from 'node:test';import assert from 'node:assert/strict';import {nyeGateAdmin} from '../.tmp/gate-test-build/api/_lib/nye-gate.js';
const owner={id:'11111111-1111-4111-8111-111111111111',email:'andremillwood@gmail.com',email_confirmed_at:'2026-12-01'};
const key='22222222-2222-4222-8222-222222222222',guest='33333333-3333-4333-8333-333333333333';
function response(){return{code:null,data:null,setHeader(){},status(n){this.code=n;return this},json(v){this.data=v;return this}}}
function fixture(outcome='recorded'){
 const calls=[];return{calls,from(t){const q={select(){return q},eq(){return q},is(){return q},in(){return q},ilike(){return q},order(){return q},limit(){return q},maybeSingle(){return Promise.resolve({data:{id:51,event_date:'2026-12-31'},error:null})},then(resolve){return resolve({data:t==='event_guest_list_entries'?[{id:guest,name:'Fixture',party_size:6}]:t==='nye_gate_entries'?[{guest_id:guest,headcount:2}]:[{email:'opt@example.test',consented_at:'2026-12-30',consent_version:'ilhh-newsletter-v1'}],error:null})}};return q},rpc(name,args){calls.push({name,args});return Promise.resolve({data:[{outcome,entry_id:key,admission_kind:'paid',headcount:2,amount_jmd:4000}],error:null})}}}
const data={requestId:key,guestId:null,headcount:2,expectedAmount:4000,paymentMethod:'cash',optIn:false};
test('only verified event staff can read or record admissions; no caller-controlled actor',async()=>{
 let db=fixture(),r=response();await nyeGateAdmin({method:'POST',body:data,query:{}},r,db,null);assert.equal(r.code,403);assert.equal(db.calls.length,0);
 r=response();await nyeGateAdmin({method:'POST',body:{...data,actor_id:owner.id},query:{}},r,db,owner);assert.equal(r.code,400);assert.equal(db.calls.length,0);
 r=response();await nyeGateAdmin({method:'POST',body:data,query:{}},r,db,owner);assert.equal(r.code,200);assert.equal(r.data.receipt.id,key);assert.equal(db.calls[0].args.p_actor_id,owner.id);assert.equal(db.calls[0].args.p_opt_in_email,null);
});
test('email only with affirmative opt-in, search returns admission counts without email; stale price rejected',async()=>{
 let db=fixture(),r=response();await nyeGateAdmin({method:'POST',query:{},body:{...data,email:'opt@example.test'}},r,db,owner);assert.equal(r.code,400);
 r=response();await nyeGateAdmin({method:'POST',query:{},body:{...data,optIn:true,email:'OPT@example.test'}},r,db,owner);assert.equal(r.code,200);assert.equal(db.calls[0].args.p_opt_in_email,'opt@example.test');
 r=response();await nyeGateAdmin({method:'POST',query:{},body:{action:'search',query:'Fixture'}},r,db,owner);assert.deepEqual(r.data.reservations,[{id:guest,name:'Fixture',partySize:6,admitted:2}]);
 r=response();await nyeGateAdmin({method:'POST',query:{},body:data},r,fixture('price_changed'),owner);assert.equal(r.code,409);assert.equal(r.data.outcome,'price_changed');
});
test('gate consent export owner only',async()=>{
 let r=response();const prior=process.env.NYE_EVENT_STAFF_EMAIL;process.env.NYE_EVENT_STAFF_EMAIL='events.adminandmanagement@gmail.com';
 try{await nyeGateAdmin({method:'GET',query:{action:'emails'}},r,fixture(),{...owner,email:'events.adminandmanagement@gmail.com'});assert.equal(r.code,403);
 r=response();await nyeGateAdmin({method:'GET',query:{action:'emails'}},r,fixture(),owner);assert.equal(r.code,200);assert.equal(r.data.subscribers.length,1);}
 finally{if(prior===undefined)delete process.env.NYE_EVENT_STAFF_EMAIL;else process.env.NYE_EVENT_STAFF_EMAIL=prior;}
});


test('second staff gets operational gate access only; generic or owner-only permissions do not follow',async()=>{
 const second={...owner,email:'tanyathelwell@gmail.com'};
 const previous={env:process.env.VERCEL_ENV,second:process.env.NYE_EVENT_SECOND_STAFF_EMAIL};
 const oldNow=Date.now;
 process.env.VERCEL_ENV='production';
 process.env.NYE_EVENT_SECOND_STAFF_EMAIL=second.email;
 Date.now=()=>Date.parse('2027-01-01T03:30:00Z');
 try{
   let r=response(),db=fixture();
   await nyeGateAdmin({method:'POST',body:data,query:{}},r,db,second);
   assert.equal(r.code,200);
   assert.equal(db.calls[0].args.p_actor_id,second.id);
   r=response();await nyeGateAdmin({method:'GET',query:{action:'emails'}},r,fixture(),second);
   assert.equal(r.code,403);
   Date.now=()=>Date.parse('2027-01-01T07:00:00Z');
   r=response();db=fixture();
   await nyeGateAdmin({method:'POST',body:data,query:{}},r,db,second);
   assert.equal(r.code,403);
   assert.equal(db.calls.length,0);
 }finally{
   Date.now=oldNow;
   if(previous.env===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=previous.env;
   if(previous.second===undefined)delete process.env.NYE_EVENT_SECOND_STAFF_EMAIL;else process.env.NYE_EVENT_SECOND_STAFF_EMAIL=previous.second;
 }
});
