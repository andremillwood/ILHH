import test from 'node:test';
import assert from 'node:assert/strict';
import {nyeAdminRsvpControls} from '../.tmp/controls-build/api/_lib/nye-admin-rsvp-controls.js';
const owner={id:'98127ab3-d2eb-4e3f-8b3f-8d8630827113',email:'andremillwood@gmail.com',email_confirmed_at:'2026-12-29'};
const cutoff='2026-12-31T23:00:00+00:00';
const snap={guest_limit:100,guest_list_enabled:true,guest_list_closes_at:cutoff,attendees:3,reservations:1,as_of:'2026-12-31T17:00:00+00:00',print_rows:null};
function response(){return {code:0,data:null,headers:{},setHeader(k,v){this.headers[k]=v},status(c){this.code=c;return this},json(x){this.data=x;return this}}}
function dbMock(data){return {calls:[],rpc(name,args){this.calls.push({name,args});return Promise.resolve({data:[data],error:null})}}}
test('owner-only private snapshot and complete print list; denies staff and malformed export',async()=>{
 let db=dbMock(snap),res=response();
 await nyeAdminRsvpControls({method:'GET'},res,db,{...owner,email:'tanyathelwell@gmail.com'});assert.equal(res.code,403);assert.equal(db.calls.length,0);
 res=response();await nyeAdminRsvpControls({method:'GET'},res,db,{...owner,email_confirmed_at:null});assert.equal(res.code,403);
 res=response();await nyeAdminRsvpControls({method:'GET'},res,db,owner);assert.equal(res.code,200);assert.equal(res.headers['Cache-Control'],'private, no-store');assert.equal(res.data.limit,100);assert.deepEqual(db.calls,[{name:'nye_rsvp_admin_snapshot',args:{p_include_print:false}}]);assert.equal('rows' in res.data,false);
 db=dbMock({...snap,print_rows:[{name:'Synthetic Person',partySize:3}]});res=response();
 await nyeAdminRsvpControls({method:'POST',body:{action:'export'}},res,db,owner);assert.equal(res.code,200);assert.deepEqual(res.data.rows,[{name:'Synthetic Person',partySize:3}]);
 db=dbMock({...snap,print_rows:[{name:'Synthetic Person',partySize:3,email:'hidden@example.test'}]});res=response();
 await nyeAdminRsvpControls({method:'POST',body:{action:'export'}},res,db,owner);assert.equal(res.code,503);
 db=dbMock({...snap,print_rows:[]});res=response();await nyeAdminRsvpControls({method:'POST',body:{action:'export'}},res,db,owner);assert.equal(res.code,503);
});
test('explicit confirmation, fixed server actor, manual retry, and conflict handling',async()=>{
 const body={action:'configure',expectedLimit:100,expectedEnabled:true,expectedCutoff:cutoff,limit:120,enabled:true,cutoff:'2027-01-01T01:00:00Z',confirmed:true};
 let db=dbMock({outcome:'changed'}),res=response();
 await nyeAdminRsvpControls({method:'POST',body:{...body,actor_id:'forged'}},res,db,owner);assert.equal(res.code,400);assert.equal(db.calls.length,0);
 res=response();await nyeAdminRsvpControls({method:'POST',body:{...body,confirmed:false}},res,db,owner);assert.equal(res.code,400);
 res=response();await nyeAdminRsvpControls({method:'POST',body},res,db,owner);assert.equal(res.code,200);assert.equal(db.calls[0].args.p_actor_id,owner.id);assert.equal(db.calls[0].args.p_limit,120);
 const requestKey='2c4e4d1b-65fb-420d-8c09-8f10574d09af';
 const add={action:'add',name:'Person Two',email:'manual@example.test',partySize:2,requestKey,confirmed:true};
 db=dbMock({outcome:'confirmed',confirmation_code:requestKey,confirmed_party_size:2});res=response();
 await nyeAdminRsvpControls({method:'POST',body:add},res,db,owner);assert.equal(res.code,200);assert.equal(res.data.partySize,2);assert.equal(res.data.confirmationCode,requestKey);assert.deepEqual(db.calls,[{name:'nye_admin_add_rsvp',args:{p_actor_id:owner.id,p_request_key:requestKey,p_name:add.name,p_email:add.email,p_party_size:2}}]);
 for(const outcome of ['duplicate','full','stale','below_booked','closed']){db=dbMock({outcome});res=response();await nyeAdminRsvpControls({method:'POST',body:add},res,db,owner);assert.equal(res.code,409);}
});

test('exact confirmed NYE staff may only export minimal list during configured production grant',async()=>{
 const env={...process.env},oldNow=Date.now;
 const expiry=Date.parse('2027-01-01T07:00:00Z');
 const printSnap={...snap,print_rows:[{name:'Fixture Guest',partySize:3}]};
 const {canExportNyeRsvp}=await import('../.tmp/controls-build/api/_lib/nye-staff-access.js');
 const config={action:'configure',expectedLimit:100,expectedEnabled:true,expectedCutoff:cutoff,limit:110,enabled:true,cutoff:'2027-01-01T01:00:00Z',confirmed:true};
 const add={action:'add',name:'Fixture Guest',email:'fixture@example.test',partySize:2,requestKey:'2c4e4d1b-65fb-420d-8c09-8f10574d09af',confirmed:true};
 process.env.VERCEL_ENV='production';
 process.env.NYE_EVENT_STAFF_EMAIL='events.adminandmanagement@gmail.com';
 process.env.NYE_EVENT_SECOND_STAFF_EMAIL='tanyathelwell@gmail.com';
 Date.now=()=>expiry-1;
 try{
  for(const email of ['events.adminandmanagement@gmail.com','tanyathelwell@gmail.com']){
   const actor={...owner,email};
   assert.equal(canExportNyeRsvp(actor),true);
   let db=dbMock(printSnap),res=response();
   await nyeAdminRsvpControls({method:'POST',body:{action:'export'}},res,db,actor);
   assert.equal(res.code,200);assert.equal(res.headers['Cache-Control'],'private, no-store');
   assert.deepEqual(Object.keys(res.data).sort(),['asOf','attendees','reservations','rows']);
   assert.deepEqual(res.data.rows,[{name:'Fixture Guest',partySize:3}]);
   assert.deepEqual(db.calls,[{name:'nye_rsvp_admin_snapshot',args:{p_include_print:true}}]);
   db=dbMock(printSnap);
   for(const req of [{method:'GET'},{method:'POST',body:config},{method:'POST',body:add},{method:'POST',body:{action:'export',eventId:50}}]){
    res=response();await nyeAdminRsvpControls(req,res,db,actor);assert.ok([400,403].includes(res.code));assert.equal(db.calls.length,0);
   }
   for(const denied of [{...actor,email_confirmed_at:null},{...actor,id:'invalid'}, {...actor,email:'random-admin@example.test',member_role:'admin'}]){
    db=dbMock(printSnap);res=response();await nyeAdminRsvpControls({method:'POST',body:{action:'export'}},res,db,denied);assert.equal(res.code,403);assert.equal(db.calls.length,0);
   }
   Date.now=()=>expiry;
   db=dbMock(printSnap);res=response();await nyeAdminRsvpControls({method:'POST',body:{action:'export'}},res,db,actor);assert.equal(res.code,403);assert.equal(db.calls.length,0);
   Date.now=()=>expiry-1;
  }
  for(const [key,email] of [['NYE_EVENT_STAFF_EMAIL','events.adminandmanagement@gmail.com'],['NYE_EVENT_SECOND_STAFF_EMAIL','tanyathelwell@gmail.com']]){
   const previous=process.env[key];delete process.env[key];
   const db=dbMock(printSnap),res=response();
   await nyeAdminRsvpControls({method:'POST',body:{action:'export'}},res,db,{...owner,email});assert.equal(res.code,403);assert.equal(db.calls.length,0);
   process.env[key]=previous;
  }
  for(const email of ['frankgriz@gmail.com','admin@ilovehiphopja.com']){
   const db=dbMock(printSnap),res=response();
   await nyeAdminRsvpControls({method:'POST',body:{action:'export'}},res,db,{...owner,email});assert.equal(res.code,403);assert.equal(db.calls.length,0);
  }
  process.env.VERCEL_ENV='preview';
  for(const email of ['events.adminandmanagement@gmail.com','tanyathelwell@gmail.com']){
   const db=dbMock(printSnap),res=response();await nyeAdminRsvpControls({method:'POST',body:{action:'export'}},res,db,{...owner,email});assert.equal(res.code,403);assert.equal(db.calls.length,0);
  }
  assert.equal(canExportNyeRsvp(owner),true);
 }finally{
  Date.now=oldNow;
  for(const key of ['VERCEL_ENV','NYE_EVENT_STAFF_EMAIL','NYE_EVENT_SECOND_STAFF_EMAIL']){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key];}
 }
});
test('explicit dual allocation is read back before owner sees its direct count limit',async()=>{
 let calls=[];const dualCutoff='2026-12-31T20:00:00+00:00';
 let limits={primary_limit:100,people_limit:150,cutoff:dualCutoff};
 let db={rpc(n){calls.push(n);return Promise.resolve({data:[n==='nye_primary_rsvp_limits'?limits:{...snap,guest_limit:150,guest_list_closes_at:dualCutoff,attendees:100,reservations:56}],error:null})}};
 let res=response();await nyeAdminRsvpControls({method:'GET'},res,db,owner);
 assert.equal(res.code,200);assert.equal(res.data.primaryLimit,100);assert.equal(res.data.attendees,100);assert.equal(res.data.reservations,56);assert.deepEqual(calls,['nye_rsvp_admin_snapshot','nye_primary_rsvp_limits']);
 limits={...limits,people_limit:151};res=response();await nyeAdminRsvpControls({method:'GET'},res,db,owner);assert.equal(res.code,503);
});
