import test from 'node:test';import assert from 'node:assert/strict';
import {nyePaidPriority} from '../.tmp/paid-api-build/api/_lib/nye-paid-priority.js';
import {nyeGateAdmin} from '../.tmp/gate-test-build/api/_lib/nye-gate.js';
import {nyeAdminRsvpControls} from '../.tmp/controls-build/api/_lib/nye-admin-rsvp-controls.js';
const id='11111111-1111-4111-8111-111111111111',key='22222222-2222-4222-8222-222222222222',guest='33333333-3333-4333-8333-333333333333';
const owner={id,email:'andremillwood@gmail.com',email_confirmed_at:'2026-12-01'};
const printSnap={as_of:'2026-12-31T17:00:00Z',reservations:1,attendees:2,print_rows:[{name:'Fixture Paid',partySize:2}]};
function response(){return {code:0,data:null,headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(v){this.data=v;return this}}}
function fixture({outcome='confirmed',rate=true,print=printSnap}={}){
 const calls=[];
 return {calls,rpc(name,args){calls.push({name,args});if(name==='consume_nye_paid_priority_rate')return Promise.resolve({data:rate,error:null});if(name==='nye_paid_priority_capacity')return Promise.resolve({data:[{state:'open',max_party_size:6,reserved_people:8,reservations:4,priority_open:true}],error:null});
 if(name==='join_nye_paid_priority')return Promise.resolve({data:[{outcome,confirmation_code:guest,confirmed_party_size:2}],error:null});
 if(name==='nye_paid_priority_print_snapshot')return Promise.resolve({data:[print],error:null});return Promise.resolve({data:[{outcome:'recorded',entry_id:key,admission_kind:'paid',headcount:2,amount_jmd:4000}],error:null});},
 from(t){const q={select(){return q},eq(){return q},is(){return q},in(){return q},ilike(){return q},order(){return q},limit(){return q},maybeSingle(){return Promise.resolve({data:{id:51,event_date:'2026-12-31'},error:null})},then(resolve){return resolve({data:t==='nye_paid_priority_reservations'?[{id:guest,name:'Fixture',party_size:2}]:t==='nye_paid_priority_admissions'?[{reservation_id:guest,nye_gate_entries:{headcount:1}}]:[],error:null})}};return q;}
 };
}
const booking={name:'Fixture Paid',email:'fixture@example.test',partySize:2,requestKey:key};
const req=(body=booking)=>({method:'POST',headers:{'x-vercel-forwarded-for':'203.0.113.1','x-forwarded-for':'198.51.100.1'},body,query:{},socket:{}});
function withEnv(fn){return async()=>{const before={...process.env},old=Date.now;process.env.VERCEL_ENV='production';process.env.CRON_SECRET='synthetic-secret-only';process.env.NYE_EVENT_STAFF_EMAIL='events.adminandmanagement@gmail.com';process.env.NYE_EVENT_SECOND_STAFF_EMAIL='tanyathelwell@gmail.com';Date.now=()=>Date.parse('2026-12-31T23:30:00Z');try{await fn()}finally{Date.now=old;for(const k of ['VERCEL_ENV','CRON_SECRET','NYE_EVENT_STAFF_EMAIL','NYE_EVENT_SECOND_STAFF_EMAIL']){if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k]}}}}
test('public paid priority projection, exact unpaid confirmation and fail-closed rate gate',withEnv(async()=>{
 let db=fixture(),r=response();await nyePaidPriority({method:'GET'},r,db);assert.deepEqual(r.data,{state:'open',maxPartySize:6,priceJmd:2000,priorityUntil:'2027-01-01T04:59:00Z'});assert.equal(r.headers['Cache-Control'],'no-store');
 r=response();db=fixture();await nyePaidPriority(req(),r,db);assert.equal(r.code,200);assert.deepEqual(r.data,{outcome:'reserved_unpaid',confirmationCode:guest,partySize:2,amountDueJmd:4000,priorityUntil:'2027-01-01T04:59:00Z'});
 assert.equal(db.calls.length,2);assert.match(db.calls[0].args.p_key,/^[a-f0-9]{64}$/);assert.equal(db.calls[0].name,'consume_nye_paid_priority_rate');assert.deepEqual(db.calls[1],{name:'join_nye_paid_priority',args:{p_name:booking.name,p_email:booking.email,p_request_key:key,p_party_size:2}});
 for(const outcome of ['waiting','closed','full','party_too_large','unconfirmed']){r=response();await nyePaidPriority(req(),r,fixture({outcome}));assert.equal(r.code,409);assert.equal('confirmationCode' in r.data,false);}
 r=response();db=fixture({rate:false});await nyePaidPriority(req(),r,db);assert.equal(r.code,429);assert.equal(db.calls.length,1);
 r=response();db=fixture();await nyePaidPriority(req({...booking,price:0}),r,db);assert.equal(r.code,400);assert.equal(db.calls.length,0);
 process.env.VERCEL_ENV='preview';r=response();db=fixture();await nyePaidPriority(req(),r,db);assert.equal(r.code,409);assert.equal(db.calls.length,0);
}));
test('paid priority search and check-in enforce real price, exact role, distinct ledger link and no contact projection',withEnv(async()=>{
 const body={requestId:key,guestId:null,paidReservationId:guest,headcount:2,expectedAmount:4000,paymentMethod:'cash',optIn:false};
 for(const email of ['events.adminandmanagement@gmail.com','tanyathelwell@gmail.com']){
  const staff={...owner,email};let db=fixture(),r=response();
  await nyeGateAdmin({method:'POST',body:{action:'search_paid',query:'Fixture'},query:{}},r,db,staff);assert.equal(r.code,200);assert.deepEqual(r.data.reservations,[{id:guest,name:'Fixture',partySize:2,admitted:1}]);
  r=response();await nyeGateAdmin({method:'POST',body,query:{}},r,db,staff);assert.equal(r.code,200);assert.equal(db.calls[0].name,'record_nye_paid_priority_entry');assert.deepEqual(db.calls[0].args,{p_request_id:key,p_reservation_id:guest,p_headcount:2,p_expected_amount:4000,p_payment_method:'cash',p_actor_id:id,p_opt_in_email:null});
  for(const bad of [{...body,expectedAmount:0,paymentMethod:null},{...body,guestId:guest},{...body,expectedAmount:2000},{...body,headcount:7}]){r=response();db=fixture();await nyeGateAdmin({method:'POST',body:bad,query:{}},r,db,staff);assert.equal(r.code,400);assert.equal(db.calls.length,0);}
  db=fixture();r=response();await nyeAdminRsvpControls({method:'POST',body:{action:'export_paid'}},r,db,staff);assert.equal(r.code,200);assert.deepEqual(r.data.rows,[{name:'Fixture Paid',partySize:2}]);assert.deepEqual(db.calls,[{name:'nye_paid_priority_print_snapshot',args:undefined}]);
 }
 let db=fixture(),r=response();await nyeGateAdmin({method:'POST',body,query:{}},r,db,{...owner,email:'other@example.test'});assert.equal(r.code,403);assert.equal(db.calls.length,0);
 r=response();db=fixture({print:{...printSnap,print_rows:[{name:'Fixture',partySize:2,email:'hidden@example.test'}]}});await nyeAdminRsvpControls({method:'POST',body:{action:'export_paid'}},r,db,owner);assert.equal(r.code,503);
 Date.now=()=>Date.parse('2027-01-01T07:00:00Z');r=response();db=fixture();await nyeAdminRsvpControls({method:'POST',body:{action:'export_paid'}},r,db,{...owner,email:'tanyathelwell@gmail.com'});assert.equal(r.code,403);assert.equal(db.calls.length,0);
}));
