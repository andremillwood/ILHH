// Pure synthetic fixtures; actual provider calls are never made.
import test from 'node:test';
import assert from 'node:assert/strict';
import {REMINDER,SUBJECT,BODY,OWNER,SEND_START,CATCHUP_START,SEND_END,recipientKey,audienceFor,sendOpen,providerSend,reminderHandler,messageDigest} from '../.tmp/reminder-test-build/api/_lib/nye-event-reminder.js';
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const row=(n,email,createdAt=SEND_START-60000)=>({id:id(n),email,created_at:new Date(createdAt).toISOString()});
const response=()=>({code:0,data:null,headers:{},setHeader(k,v){this.headers[k]=v},status(c){this.code=c;return this},json(o){this.data=o;return this}});
const pause=async()=>{};
function mockDb(comp,paid,{eventDate='2026-12-31',eventId=51,errorKind=null,cancelOnRecheck=null,badCount=false}={}){
 const visits=[];
 return {visits,from(table){
  const kind=table==='event_guest_list_entries'?'comp':table==='nye_paid_priority_reservations'?'paid':'event';
  assert.ok(['event_guest_list_entries','nye_paid_priority_reservations','events'].includes(table));
  let target=null,active=false,phase='';let countRequested=false;
  const rows=()=>kind==='comp'?comp:paid;
  const chain={
   select(fields,options){assert.ok(fields==='id,email,created_at'||fields==='id,event_date');countRequested=options?.count==='exact';return chain},
   eq(k,v){if(k==='event_id')assert.equal(v,51);else if(k==='id'){if(kind==='event')assert.equal(v,51);else target=v;}else assert.fail('unexpected filter');return chain},
   is(k,v){assert.equal(kind,'comp');assert.equal(k,'cancelled_at');assert.equal(v,null);active=true;return chain},
   order(k){assert.equal(k,'id');return chain},
   limit(n){assert.equal(n,101);phase='list';return chain},
   abortSignal(){return chain},
   async maybeSingle(){
    if(kind==='event')return {data:{id:eventId,event_date:eventDate},error:null};
    assert.equal(kind==='comp',active);visits.push({kind,phase:'active',target});
    const found=rows().find(x=>x.id===target&&!(kind==='comp'&&(x.cancelled||x.id===cancelOnRecheck)));
    return {data:found||null,error:errorKind===kind?'fixture error':null};
   },
   then(resolve){
    assert.equal(phase,'list');assert.equal(countRequested,true);assert.equal(kind==='comp',active);
    visits.push({kind,phase:'list'});
    const data=rows().filter(x=>!(kind==='comp'&&x.cancelled));
    resolve({data,count:badCount?data.length+1:data.length,error:errorKind===kind?'fixture error':null});
   }
  };return chain;
 }};
}
async function withClock(now,fn){
 const env=process.env.VERCEL_ENV,clock=Date.now;process.env.VERCEL_ENV='production';Date.now=()=>now;
 try{return await fn()}finally{Date.now=clock;if(env===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=env;}
}
async function preview(db,sender,query={}){const res=response();await reminderHandler({method:'GET',query},res,db,OWNER,true,sender,pause);return res;}
function body(preview,offset=0){return {campaign:REMINDER,confirm:true,count:preview.data.eligible,digest:preview.data.digest,messageDigest:preview.data.messageDigest,phase:preview.data.phase,cutoff:preview.data.cutoff,offset};}
async function post(db,b,sender){const res=response();await reminderHandler({method:'POST',body:b},res,db,OWNER,true,sender,pause);return res;}
test('reminder distinct, within 24h, environment and time guarded; exact recognizable approved text',()=>{
 assert.equal(REMINDER,'ilhh-nye-2026-event-reminder-v1');
 assert.equal(SUBJECT,"Tonight: I Luv Hip Hop NYE | Let's bring in 2027 together");
 assert.ok(BODY.includes('J$500 drink specials, powered by Monymusk.'));
 assert.ok(BODY.includes('Comp'+'limentary RSVP admission is valid before 10 p.m.'));
 assert.ok(BODY.includes('J$2,000 per person is payable at the gate, with priority until 11:59 p.m.'));
 assert.ok(BODY.includes('Masks are encouraged, and a limited number will be available'));
 assert.ok(SEND_END-SEND_START<86400000);assert.equal(sendOpen('preview',SEND_START),false);assert.equal(sendOpen('production',SEND_START-1),false);assert.equal(sendOpen('production',SEND_START),true);assert.equal(sendOpen('production',SEND_END),false);
});
test('union dedupes primary recipients across comp and paid; edited/current comp allowed, test addresses excluded, exact scope digest changes',()=>{
 const a=audienceFor([row(1,' Alex@guest-domain.com '),row(2,'alice@guest-domain.com'),row(3,'a@example.test')],[row(4,'alex@guest-domain.com'),row(5,'bob@guest-domain.com')]);
 assert.equal(a.eligible,3);assert.equal(a.both,1);assert.equal(a.invalid,1);assert.equal(a.duplicates,1);assert.equal(a.recipients[0].email,'alex@guest-domain.com');
 assert.equal(recipientKey(' Alex@guest-domain.com '),recipientKey('alex@guest-domain.com'));
 assert.notEqual(recipientKey('alice@guest-domain.com'),recipientKey('alex@guest-domain.com'));
 assert.notEqual(a.digest,audienceFor([row(11,'alex@guest-domain.com'),row(2,'alice@guest-domain.com'),row(3,'a@example.test')],[row(4,'alex@guest-domain.com'),row(5,'bob@guest-domain.com')]).digest);
});
test('provider uses exactly one normalized recipient, fixed subject/body and idempotency, no CC/BCC or raw response; unknown and quota distinct',async()=>{
 const key=process.env.RESEND_API_KEY;process.env.RESEND_API_KEY='synthetic-test-only';
 try{
  let calls=0;
  const r=await providerSend(' Alex@guest-domain.com ',async(url,init)=>{
   calls++;assert.equal(url,'https://api.resend.com/emails');const data=JSON.parse(init.body);
   assert.deepEqual(data.to,['alex@guest-domain.com']);assert.equal(data.cc,undefined);assert.equal(data.bcc,undefined);
   assert.equal(data.reply_to,OWNER);assert.equal(data.subject,SUBJECT);assert.equal(data.text,BODY);
   assert.match(data.from,/Events </);assert.equal(init.headers['Idempotency-Key'],recipientKey('alex@guest-domain.com'));
   return new Response(JSON.stringify({id:'fixture-provider-id'}),{status:200});
  });assert.deepEqual(r,{state:'accepted'});assert.equal(calls,1);
  assert.equal((await providerSend('alex@guest-domain.com',async()=>{throw Error('fixture transport')})).state,'unknown');
  assert.equal((await providerSend('alex@guest-domain.com',async()=>new Response('{}',{status:200}))).state,'unknown');
  assert.equal((await providerSend('alex@guest-domain.com',async()=>new Response('{}',{status:429}))).reason,'provider_quota_or_rate_limit');
  assert.equal((await providerSend('alex@guest-domain.com',async()=>new Response('{}',{status:409}))).state,'unknown');
 }finally{if(key===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=key}
});
test('pre-send preview is aggregate-only and verified owner; POST before cutoff cannot call provider',async()=>withClock(SEND_START-1000,async()=>{
 const db=mockDb([row(1,'a@guest-domain.com'),{...row(2,'cancel@guest-domain.com'),cancelled:true}],[row(3,'b@guest-domain.com')]);let calls=0;const sender=async()=>{calls++;return {state:'accepted'}};
 const denied=response();await reminderHandler({method:'GET'},denied,db,'someone@guest-domain.com',true,sender,pause);assert.equal(denied.code,403);
 const p=await preview(db,sender);assert.equal(p.code,200);assert.equal(p.data.activePrimary,2);assert.equal(p.data.sendOpen,false);assert.equal(p.data.recipients,undefined);assert.equal(p.data.emails,undefined);assert.ok(!JSON.stringify(p.data).includes('a@guest-domain.com'));
 const r=await post(db,body(p),sender);assert.equal(r.code,410);assert.equal(calls,0);
}));
test('exact digest, body digest, count and source guard; batch offset bounded; no duplicate across paid/comp',async()=>withClock(SEND_START+1000,async()=>{
 const comp=[row(1,'a@guest-domain.com'),row(2,'b@guest-domain.com'),row(3,'c@guest-domain.com')],paid=[row(4,'a@guest-domain.com'),row(5,'d@guest-domain.com'),row(6,'e@guest-domain.com'),row(7,'f@guest-domain.com')];
 const db=mockDb(comp,paid);const sent=[];const sender=async e=>{sent.push(e);return {state:'accepted'}};
 const p=await preview(db,sender);assert.equal(p.data.eligible,6);assert.equal(p.data.bothLists,1);assert.equal(p.data.messageDigest,messageDigest());
 assert.equal((await post(db,{...body(p),digest:'wrong'},sender)).code,409);
 assert.equal((await post(db,{...body(p),messageDigest:'wrong'},sender)).code,400);
 assert.equal((await post(db,{...body(p),to:'other'},sender)).code,400);assert.equal(sent.length,0);
 let r=await post(db,body(p),sender);assert.equal(r.code,200);assert.equal(r.data.accepted,5);assert.equal(r.data.nextOffset,5);assert.equal(r.data.complete,false);
 r=await post(db,body(p,5),sender);assert.equal(r.data.accepted,1);assert.equal(r.data.complete,true);assert.equal(new Set(sent).size,6);assert.equal(sent.length,6);
 assert.ok(!JSON.stringify(r.data).includes('a@guest-domain.com'));
}));
test('cancelled/edited source stops before send, unknown stops without automatic resend, accepted count accurate',async()=>withClock(SEND_START+1000,async()=>{
 const comp=[row(1,'a@guest-domain.com'),row(2,'b@guest-domain.com'),row(3,'c@guest-domain.com')];
 let calls=0;const unknown=async()=>{calls++;return calls===1?{state:'accepted'}:{state:'unknown',reason:'provider_unconfirmed'}};
 let db=mockDb(comp,[]),p=await preview(db,unknown),r=await post(db,body(p),unknown);assert.equal(r.data.accepted,1);assert.equal(r.data.unknown,1);assert.equal(r.data.stopped,'provider_unconfirmed');assert.equal(r.data.nextOffset,1);assert.equal(calls,2);
 calls=0;db=mockDb(comp,[],{cancelOnRecheck:id(1)});p=await preview(db,unknown);r=await post(db,body(p),unknown);assert.equal(r.data.stopped,'audience_changed');assert.equal(calls,0);
 db=mockDb(comp,[],{errorKind:'paid'});r=await preview(db,unknown);assert.equal(r.code,503);assert.equal(calls,0);
 db=mockDb(comp,[],{badCount:true});r=await preview(db,unknown);assert.equal(r.code,503);assert.equal(calls,0);
 db=mockDb(comp,[],{eventDate:'2026-12-30'});r=await preview(db,unknown);assert.equal(r.code,503);assert.equal(calls,0);
}));
test('quota rejection stops first failing recipient; stale audience needs new preview',async()=>withClock(SEND_START+1000,async()=>{
 const comp=[row(1,'a@guest-domain.com'),row(2,'b@guest-domain.com'),row(3,'c@guest-domain.com')],paid=[];
 let calls=0;const sender=async()=>{calls++;return {state:'rejected',reason:'provider_quota_or_rate_limit'}};
 const p=await preview(mockDb(comp,paid),sender);
 const r=await post(mockDb(comp,paid),body(p),sender);assert.equal(r.data.accepted,0);assert.equal(r.data.rejected,1);assert.equal(calls,1);
 const stale=await post(mockDb(comp,[row(4,'d@guest-domain.com')]),body(p),sender);assert.equal(stale.code,409);assert.equal(calls,1);
}));

test('5pm catch-up targets only post-initial-cutoff RSVPs, excludes prior active addresses, same provider key',async()=>{
 const cutoff=SEND_START+10000;
 const old=row(1,'old@guest-domain.com'),newOne=row(2,'new@guest-domain.com',cutoff+1000),oldCross=row(3,'OLD@guest-domain.com',cutoff+2000),newPaid=row(4,'paid@guest-domain.com',cutoff+3000);
 const db=mockDb([old,newOne],[oldCross,newPaid]);const sent=[];const sender=async e=>{sent.push(e);return {state:'accepted'}};
 await withClock(cutoff,async()=>{
  const p=await preview(db,sender);assert.equal(p.data.cutoff,new Date(cutoff).toISOString());assert.equal(p.data.eligible,1);
  assert.equal((await post(db,body(p),sender)).data.complete,true);
  assert.deepEqual(sent,['old@guest-domain.com']);
  assert.equal((await preview(db,sender,{phase:'catchup',cutoff:p.data.cutoff})).code,410);
 });
 await withClock(CATCHUP_START+3000,async()=>{
  const p=await preview(db,sender,{phase:'catchup',cutoff:new Date(cutoff).toISOString()});
  assert.equal(p.code,200);assert.equal(p.data.eligible,2);assert.equal(p.data.phaseExcluded,1);
  assert.equal((await post(db,body(p),sender)).data.complete,true);
  assert.deepEqual(sent,['old@guest-domain.com','new@guest-domain.com','paid@guest-domain.com']);
  assert.equal((await preview(db,sender,{phase:'catchup'})).code,400);
 });
});
