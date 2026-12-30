import assert from 'node:assert/strict';
import test from 'node:test';
import {holidayAdmission} from '../.tmp/staff-test-build/api/_lib/holiday-admission.js';
const key='11111111-1111-4111-8111-111111111111',code='22222222-2222-4222-8222-222222222222';
function response(){return {code:null,data:null,setHeader(){},status(n){this.code=n;return this},json(v){this.data=v;return this}}}
function fixture(outcome='confirmed',size=6){return {calls:[],from(table){const q={select(){return q},eq(){return q},maybeSingle(){return Promise.resolve({data:table==='events'?{id:51,event_date:'2026-12-31'}:null,error:null})},insert(){return Promise.resolve({error:null})}};return q;},rpc(name,args){this.calls.push({name,args});return Promise.resolve({data:name==='nye_guest_capacity'?[{guest_list_state:'open',available_party_size:6,attendees:43,reservations:20}]:[{outcome,confirmation_code:code,confirmed_party_size:size}],error:null})}}}
test('public capacity exposes only max party size and POST trusts database result, not submitted count',async()=>{
 const env=process.env.VERCEL_ENV;process.env.VERCEL_ENV='preview';
 try{
 let db=fixture('confirmed',5),r=response();
 await holidayAdmission({method:'GET',headers:{},socket:{}},r,db);
 assert.deepEqual(r.data,{guestListState:'open',maxPartySize:6,checkoutUrl:null});
 const body={name:'Sample Guest',email:'sample@example.test',requestKey:key,partySize:6};
 r=response();await holidayAdmission({method:'POST',body,headers:{},socket:{}},r,db);
 assert.equal(r.code,200);assert.equal(r.data.partySize,5);assert.equal(r.data.guestEmail,'outside_window');
 assert.equal(db.calls.at(-1).args.p_party_size,6);
 db=fixture();r=response();await holidayAdmission({method:'POST',body:{...body,partySize:7},headers:{},socket:{}},r,db);assert.equal(r.code,400);assert.equal(db.calls.length,0);
 db=fixture('party_too_large');r=response();await holidayAdmission({method:'POST',body,headers:{},socket:{}},r,db);assert.equal(r.code,409);assert.match(r.data.error,/smaller group/);
 }finally{if(env===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=env;}
});
