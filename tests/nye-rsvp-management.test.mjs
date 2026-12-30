import test from 'node:test';
import assert from 'node:assert/strict';
import { canManageNye,canCorrectNyeContact,isReservedNyeStaff,configuredNyeStaffEmail,NYE_STAFF_END } from '../.tmp/staff-test-build/api/_lib/nye-staff-access.js';
import { nyeRsvpManagement } from '../.tmp/staff-test-build/api/_lib/nye-rsvp-management.js';
const staffEmail='events.adminandmanagement@gmail.com';
const staff={id:'98127ab3-d2eb-4e3f-8b3f-8d8630827113',email:staffEmail,email_confirmed_at:'2026-12-29'};
const owner={...staff,email:'andremillwood@gmail.com'};
const guest={id:'bade5d80-caa8-4f3c-a648-6d8762cba69d',name:'Guest One',revision:4,created_at:'2026-12-29',edited_at:null};
test('verified exact staff identity, expiry, config closed by default and owner-only contact',()=>{
  assert.equal(configuredNyeStaffEmail('other@example.com'),null);
  assert.equal(canManageNye(staff,NYE_STAFF_END-1,''),false);
  assert.equal(canManageNye(staff,NYE_STAFF_END-1,staffEmail),true);
  assert.equal(canManageNye(staff,NYE_STAFF_END,staffEmail),false);
  assert.equal(canManageNye({...staff,email_confirmed_at:null},NYE_STAFF_END-1,staffEmail),false);
  assert.equal(canManageNye({...staff,email:'member@example.com',member_role:'admin'},NYE_STAFF_END-1,staffEmail),false);
  assert.equal(canManageNye(owner,NYE_STAFF_END+1,''),true);
  assert.equal(isReservedNyeStaff(staff),true);
  assert.equal(canCorrectNyeContact(staff),false);
  assert.equal(canCorrectNyeContact(owner),true);
});
function response(){return {code:0,data:null,headers:{},setHeader(k,v){this.headers[k]=v},status(c){this.code=c;return this},json(x){this.data=x;return this}}}
function dbMock(outcome='changed'){
  return {calls:[],rpc(name,args){this.calls.push({name,args});return Promise.resolve({data:[{outcome}],error:null});},from(table){
    const self=this;
    const q={select(fields){self.calls.push({table,fields});return q},eq(k,v){self.calls.push({k,v});return q},is(k,v){self.calls.push({k,v});return q},order(){return q},limit(){return Promise.resolve({data:[guest],count:1,error:null})},maybeSingle(){return Promise.resolve({data:{id:51,event_date:'2026-12-31'},error:null})}};
    return q;
  }};
}
test('scoped active guest list, private responses, writes reject forged actor/id and no unconfirmed contact changes',async()=>{
  const old=process.env.NYE_EVENT_STAFF_EMAIL,oldNow=Date.now;
  process.env.NYE_EVENT_STAFF_EMAIL=staffEmail;Date.now=()=>NYE_STAFF_END-10000;
  try {
    let db=dbMock(),res=response();
    await nyeRsvpManagement({method:'GET'},res,db,{...staff,email:'random@example.com',member_role:'admin'});assert.equal(res.code,403);assert.equal(db.calls.length,0);
    res=response();await nyeRsvpManagement({method:'GET'},res,db,staff);assert.equal(res.code,200);assert.equal(res.data.canCorrectContact,false);assert.equal(res.data.total,1);
    assert.equal(res.headers['Cache-Control'],'private, no-store');
    const select=db.calls.find(x=>x.table==='event_guest_list_entries');assert.equal(select.fields,'id,name,created_at,revision,edited_at,party_size');assert.ok(db.calls.some(x=>x.k==='cancelled_at'&&x.v===null));
    db=dbMock();res=response();
    const body={action:'edit',guestId:guest.id,expectedRevision:4,name:'Corrected name'};
    await nyeRsvpManagement({method:'PUT',body:{...body,actor_id:'fake'}},res,db,staff);assert.equal(res.code,400);assert.ok(!db.calls.some(x=>x.name==='manage_nye_rsvp_revision'));
    res=response();await nyeRsvpManagement({method:'PUT',body:{...body,correctedEmail:'new@real-domain.com',contactCorrectionConfirmed:true}},res,db,staff);assert.equal(res.code,403);
    res=response();await nyeRsvpManagement({method:'PUT',body},res,db,staff);assert.equal(res.code,200);assert.deepEqual(db.calls.at(-1),{name:'manage_nye_rsvp_revision',args:{p_guest_id:guest.id,p_expected_revision:4,p_actor_id:staff.id,p_action:'edit',p_name:'Corrected name',p_email:null,p_table_reconciliation_confirmed:false}});
    res=response();await nyeRsvpManagement({method:'PUT',body:{...body,correctedEmail:'new@real-domain.com'}},res,db,owner);assert.equal(res.code,403);
    res=response();await nyeRsvpManagement({method:'PUT',body:{...body,correctedEmail:'new@real-domain.com',contactCorrectionConfirmed:true}},res,db,owner);assert.equal(res.code,200);
    res=response();await nyeRsvpManagement({method:'DELETE',body},res,db,staff);assert.equal(res.code,405);
    res=response();await nyeRsvpManagement({method:'PUT',body:{action:'cancel',guestId:guest.id,expectedRevision:4,confirmed:true}},res,db,staff);assert.equal(res.code,400);
    db=dbMock('cancelled');res=response();await nyeRsvpManagement({method:'PUT',body:{action:'cancel',guestId:guest.id,expectedRevision:4,confirmed:true,tableReconciliationConfirmed:true}},res,db,staff);assert.equal(res.code,200);assert.equal(res.data.outcome,'cancelled');
  }finally{Date.now=oldNow;if(old===undefined)delete process.env.NYE_EVENT_STAFF_EMAIL;else process.env.NYE_EVENT_STAFF_EMAIL=old;}
});


test('second exact production staff slot is independently revocable, expires, and cannot inherit broader administration',()=>{
  const secondEmail='tanyathelwell@gmail.com', second={...staff,email:secondEmail};
  const oldEnv=process.env.VERCEL_ENV;
  process.env.VERCEL_ENV='production';
  try{
    assert.equal(canManageNye(second,NYE_STAFF_END-1,staffEmail,''),false);
    assert.equal(canManageNye(second,NYE_STAFF_END-1,staffEmail,secondEmail),true);
    assert.equal(canManageNye(staff,NYE_STAFF_END-1,staffEmail,secondEmail),true);
    assert.equal(canManageNye(second,NYE_STAFF_END,staffEmail,secondEmail),false);
    assert.equal(canManageNye({...second,email_confirmed_at:null},NYE_STAFF_END-1,staffEmail,secondEmail),false);
    assert.equal(canManageNye({...second,id:'invalid'},NYE_STAFF_END-1,staffEmail,secondEmail),false);
    assert.equal(canManageNye({...second,email:'other@example.com',member_role:'admin'},NYE_STAFF_END-1,staffEmail,'other@example.com'),false);
    assert.equal(canManageNye(second,NYE_STAFF_END-1,secondEmail,''),false);
    assert.equal(canManageNye(staff,NYE_STAFF_END-1,'',staffEmail),false);
    assert.equal(canCorrectNyeContact(second),false);
    assert.equal(isReservedNyeStaff(second),true);
    assert.equal(canManageNye(owner,NYE_STAFF_END+1,staffEmail,''),true);
    process.env.VERCEL_ENV='preview';
    assert.equal(canManageNye(second,NYE_STAFF_END-1,staffEmail,secondEmail),false);
  } finally {if(oldEnv===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=oldEnv;}
});
