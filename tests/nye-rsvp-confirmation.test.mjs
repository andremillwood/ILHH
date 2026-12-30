import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmGuestEmail, confirmationMessage, recentGuest, receiptKey, CONFIRMATION_START, CONFIRMATION_END, RECEIPT_TABLE, confirmationAdmin } from '../.tmp/confirmation-test-build/api/_lib/nye-rsvp-confirmation.js';
const actualNow=CONFIRMATION_START+60000;
const g={id:'27ee4b69-00d8-441f-8810-f3ab40dac020',name:'Test Guest',email:'guest@real-domain.com',created_at:new Date(CONFIRMATION_START+1000).toISOString()};
const good=async()=>({skipped:false,data:{id:'synthetic-provider-id'}});
function doTest(fn) {return async()=>{const prev=process.env.VERCEL_ENV, old=Date.now;process.env.VERCEL_ENV='production';Date.now=()=>actualNow;try{await fn()}finally{Date.now=old;if(prev===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=prev}}}
function dbMock({rows=[g], failReceipt=false, failInsert=false, eventDate='2026-12-31'}={}) {
  const receipts=[];
  return {receipts,from(table) {
    let key=null, selectField=null, insertData=null;
    const q={select(x){selectField=x;return q},eq(k,v){if(k==='receipt_key')key=v;return q},gte(){return q},is(){return q},order(){return q},limit(){return q},abortSignal(){return q},
      insert(d){insertData=d;return q},maybeSingle:async()=>({data:table==="event_guest_list_entries"?rows[0]:{id:51,event_date:eventDate},error:null}),
      then(resolve){if(table==='event_guest_list_entries') return resolve({data:rows,count:rows.length,error:null});
        assert.equal(table,RECEIPT_TABLE);
        if(insertData){if(failInsert)return resolve({error:true}); assert.deepEqual(Object.keys(insertData).sort(),['event_id','provider_message_id','receipt_key']);receipts.push(insertData);return resolve({error:null});}
        if(failReceipt)return resolve({error:true});
        return resolve({data:key?receipts.filter(r=>r.receipt_key===key):receipts,error:null});
      }
    };
    return q;
  }};
}
function response(){return {code:0,data:null,setHeader(){},status(c){this.code=c;return this},json(o){this.data=o;return this}}}
test('single recipient, truthful date, admission, Monymusk, and private code',()=>{
  const m=confirmationMessage(g);assert.equal(m.to,g.email);assert.equal(m.replyTo,'andremillwood@gmail.com');assert.match(m.intro,/Monymusk/);assert.match(m.intro,/before 10 p.m./);assert.match(m.intro,/J\$2,000/);assert.equal(m.sections[0].rows.find(r=>r[0]==='Confirmation code')[1],g.id);assert.equal(m.idempotencyKey,'ilhh-nye-rsvp-confirmation/'+receiptKey(g.id));assert.equal(m.redactProviderErrors,true);
});
test('boundaries: old audience excluded, preview, malformed future, test, expired idempotency and event cutoff',()=>{
  assert.equal(recentGuest(g,actualNow,'production'),true);
  assert.equal(recentGuest({...g,created_at:new Date(CONFIRMATION_START-1).toISOString()},actualNow,'production'),false);
  for(const env of ['preview','development',undefined]) assert.equal(recentGuest(g,actualNow,env),false);
  assert.equal(recentGuest({...g,created_at:new Date(actualNow+1).toISOString()},actualNow,'production'),false);
  assert.equal(recentGuest({...g,email:'guest@example.com'},actualNow,'production'),false);
  assert.equal(recentGuest(g,actualNow+24*3600_000,'production'),false);
  assert.equal(recentGuest({...g,created_at:new Date(CONFIRMATION_END-1000).toISOString()},CONFIRMATION_END,'production'),false);
});
test('provider accepted receipt permanently prevents re-send; no raw guest fields in ledger',doTest(async()=>{
  const db=dbMock();let calls=0;
  const sender=async()=>{calls++;return good()};
  assert.equal(await confirmGuestEmail(db,g,sender),'accepted');assert.equal(await confirmGuestEmail(db,g,sender),'accepted');assert.equal(calls,1);
  assert.deepEqual(db.receipts,[{receipt_key:receiptKey(g.id),event_id:51,provider_message_id:'synthetic-provider-id'}]);assert.ok(!JSON.stringify(db.receipts).includes(g.email));assert.ok(!JSON.stringify(db.receipts).includes(g.id));
}));
test('provider failure is pending; accepted sends with bookkeeping failure are distinguished',doTest(async()=>{
  for(const sender of [async()=>({skipped:true}),async()=>({skipped:false,error:{message:'synthetic'}}),async()=>({skipped:false,data:{}}),async()=>{throw Error('timeout')}]) {
    const db=dbMock();assert.equal(await confirmGuestEmail(db,g,sender),'pending');assert.equal(db.receipts.length,0);
  }
  let calls=0;const fn=async()=>{calls++;return good()};
  assert.equal(await confirmGuestEmail(dbMock({failReceipt:true}),g,fn),'pending');assert.equal(calls,0);
  assert.equal(await confirmGuestEmail(dbMock({failInsert:true}),g,fn),'accepted_unrecorded');assert.equal(calls,1);
  assert.equal(await confirmGuestEmail(dbMock({failReceipt:true}),{...g,created_at:new Date(CONFIRMATION_START-1000).toISOString()},fn),'pending');assert.equal(calls,1);
}));
test('admin recovery owner-only and bounded, GET never sends, retries use stable key, status omits recipient data',doTest(async()=>{
  const db=dbMock();let calls=0;const sender=async(m)=>{calls++;assert.equal(m.idempotencyKey,confirmationMessage(g).idempotencyKey);return good()};
  let res=response();await confirmationAdmin({method:'GET'},res,db,'other@real-domain.com',true,sender);assert.equal(res.code,403);
  res=response();await confirmationAdmin({method:'GET'},res,db,'andremillwood@gmail.com',false,sender);assert.equal(res.code,403);
  res=response();await confirmationAdmin({method:'GET'},res,db,'andremillwood@gmail.com',true,sender);assert.deepEqual(res.data,{total:1,accepted:0,pending:1,review:0});assert.equal(calls,0);
  res=response();await confirmationAdmin({method:'POST',body:{}},res,db,'andremillwood@gmail.com',true,sender);assert.equal(res.code,400);assert.equal(calls,0);
  res=response();await confirmationAdmin({method:'POST',body:{confirm:true}},res,db,'andremillwood@gmail.com',true,sender);assert.deepEqual(res.data,{recovered:1,remaining:0});assert.equal(calls,1);
  res=response();await confirmationAdmin({method:'POST',body:{confirm:true}},res,db,'andremillwood@gmail.com',true,sender);assert.deepEqual(res.data,{recovered:0,remaining:0});assert.equal(calls,1);
}));

test('receipt store unavailable is honest and does not batch send',doTest(async()=>{
  const db=dbMock({failReceipt:true});let calls=0;
  const sender=async()=>{calls++;return good()};
  let res=response();await confirmationAdmin({method:'GET'},res,db,'andremillwood@gmail.com',true,sender);
  assert.deepEqual(res.data,{total:1,accepted:null,pending:1,review:0,receiptTracking:false});assert.equal(calls,0);
  res=response();await confirmationAdmin({method:'POST',body:{confirm:true}},res,db,'andremillwood@gmail.com',true,sender);assert.equal(res.code,503);assert.equal(calls,0);
}));

test('edited guest remains outside automatic mail window',doTest(async()=>{
  const changed={...g,edited_at:new Date(actualNow).toISOString()};
  assert.equal(recentGuest(changed,actualNow,'production'),false);
  let calls=0;const db=dbMock({rows:[changed]});db.receipts.push({receipt_key:receiptKey(g.id),event_id:51});
  assert.equal(await confirmGuestEmail(db,changed,async()=>{calls++;return good()}),'outside_window');assert.equal(calls,0);
  const res=response();await confirmationAdmin({method:'GET'},res,db,'andremillwood@gmail.com',true);assert.deepEqual(res.data,{total:1,accepted:0,pending:0,review:1});assert.equal(db.receipts.length,1);
}));
test('guest removed or revised after recovery selection is never newly emailed',doTest(async()=>{
  for(const rows of [[],[{...g,name:'New Name'}],[{...g,email:'edited@real-domain.com'}]]) {
    let calls=0;assert.equal(await confirmGuestEmail(dbMock({rows}),g,async()=>{calls++;return good()}),'pending');assert.equal(calls,0);
  }
}));
test('group confirmation says six people, arrive together and same immutable idempotency key',()=>{
 const m=confirmationMessage({...g,party_size:6});assert.match(m.intro,/covers 6 people/);assert.match(m.intro,/Arrive together/);assert.match(m.intro,/not a table reservation/);
 assert.equal(m.sections[0].rows.find(r=>r[0]==='Party size')[1],'6');assert.equal(m.idempotencyKey,confirmationMessage(g).idempotencyKey);
 assert.equal(confirmationMessage({...g,party_size:1}).intro,confirmationMessage(g).intro);
});
