import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const newer='20261230001300_nye_paid_priority_reservations.sql';
const file=f=>readFileSync('supabase/migrations/'+f,'utf8');
async function fixture(expired=false){
 const db=new PGlite();
 await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.events(id integer primary key,event_date date not null); grant usage on schema public to service_role,authenticated,anon; grant select on events to service_role; insert into events values(51,'2026-12-31'),(50,'2026-12-24'); create table public.rate_limit_events(id bigserial primary key,bucket text not null,key text not null,count integer default 1,window_start timestamptz not null,updated_at timestamptz default now(),unique(bucket,key,window_start));");
 await db.exec(file('20261206_holiday_guest_list.sql'));
 await db.exec("insert into event_admission_settings(event_id,guest_limit,guest_list_enabled,guest_list_closes_at) values(51,100,true,'2026-12-31 23:00Z'),(50,60,true,'2027-01-01 02:00Z')");
 for(const f of ['20261230000100_nye_rsvp_confirmation_receipts.sql','20261230000200_nye_rsvp_staff_management.sql','20261230000300_nye_table_reservations.sql','20261230000400_nye_party_reservations.sql'])await db.exec(file(f));
 // Test-only deterministic gate time shifts; candidate migration compiled byte-exact unless testing expiry.
 let gate=file('20261230000500_nye_gate_admissions.sql');for(const [stamp,mins] of [['2027-01-01 02:00:00+00',-30],['2027-01-01 03:00:00+00',30],['2027-01-01 07:00:00+00',120]])gate=gate.replaceAll(stamp,new Date(Date.now()+mins*60000).toISOString());await db.exec(gate);
 await db.exec(file('20261230001200_nye_admin_rsvp_controls.sql'));
 const comp=(await db.query("insert into event_guest_list_entries(event_id,request_key,name,email,party_size) values(51,$1,'Existing Guest','comp@example.test',3) returning id",[randomUUID()])).rows[0].id;
 const original=(await db.query("select * from event_admission_settings order by event_id")).rows;
 const guests=(await db.query("select * from event_guest_list_entries")).rows;
 const sql=expired?file(newer).replaceAll('2027-01-01 04:59:00+00',new Date(Date.now()-60000).toISOString()):file(newer);
 await db.exec(sql);
 assert.deepEqual((await db.query("select * from event_admission_settings order by event_id")).rows,original);
 assert.deepEqual((await db.query("select * from event_guest_list_entries")).rows,guests);
 return {db,comp};
}
const one=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
test('closed-by-default, separate bounded headcount, explicit unpaid priority, same lock, duplicate and expiry-safe gate linkage',async()=>{
 const {db,comp}=await fixture();
 try{
  const capacity=()=>one(db,'select * from nye_paid_priority_capacity()');
  const join=(name,email,size,key=randomUUID())=>one(db,'select * from join_nye_paid_priority($1,$2,$3,$4)',[name,email,key,size]);
  const actor=randomUUID(),key=randomUUID();
  assert.equal((await capacity()).state,'closed');
  assert.equal((await join('Test Guest','paid@example.test',6,key)).outcome,'closed');
  for(const f of ['nye_paid_priority_capacity()','join_nye_paid_priority(text,text,uuid,integer)','record_nye_paid_priority_entry(uuid,uuid,integer,integer,text,uuid,text)','consume_nye_paid_priority_rate(text)','nye_paid_priority_print_snapshot()']){
   for(const role of ['anon','authenticated','service_role'])assert.equal((await one(db,"select has_function_privilege($1,$2,'execute') allowed",[role,'public.'+f])).allowed,role==='service_role');
  }
  for(const t of ['nye_paid_priority_reservations','nye_paid_priority_admissions','nye_paid_priority_settings']){
   for(const role of ['anon','authenticated','service_role'])assert.equal((await one(db,"select has_table_privilege($1,$2,'insert,update,delete') allowed",[role,'public.'+t])).allowed,false);
  }
  await db.exec(readFileSync("docs/nye-paid-priority-enable-approved.sql","utf8"));
  assert.equal((await capacity()).state,'waiting');assert.equal((await join('Test Guest','paid@example.test',6,key)).outcome,'waiting');
  await db.exec("update event_admission_settings set guest_list_enabled=false where event_id=51");
  assert.equal((await capacity()).state,'open');
  await db.exec('set role service_role');
  assert.equal((await join('Existing Guest','comp@example.test',1)).outcome,'unconfirmed');
  const reserved=await join('Test Guest','paid@example.test',6,key);assert.equal(reserved.outcome,'confirmed');assert.equal(reserved.confirmed_party_size,6);
  assert.deepEqual(await join('Test Guest','paid@example.test',6,key),reserved);
  assert.equal((await join('Test Guest','paid@example.test',5,key)).outcome,'unconfirmed');
  assert.equal((await join('Other','paid@example.test',1)).outcome,'unconfirmed');
  assert.equal(Number((await one(db,'select count(*) n from nye_gate_entries')).n),0);
  assert.equal(Number((await one(db,'select count(*) n from nye_rsvp_confirmation_receipts')).n),0);
  for(let i=0;i<6;i++)assert.equal((await one(db,"select consume_nye_paid_priority_rate($1) ok",['a'.repeat(64)])).ok,true);
  assert.equal((await one(db,"select consume_nye_paid_priority_rate($1) ok",['a'.repeat(64)])).ok,false);
  await db.exec('reset role');await db.exec("update event_admission_settings set guest_list_enabled=true where event_id=51");
  assert.equal((await capacity()).state,'waiting');assert.deepEqual(await join('Test Guest','paid@example.test',6,key),reserved);
  await assert.rejects(db.query("select * from join_event_guest_list(51,'Duplicate','paid@example.test',$1,1)",[randomUUID()]),/existing paid-priority/i);
  await assert.rejects(db.query("update event_admission_settings set guest_limit=101 where event_id=51"),/cannot exceed 100/i);
  await db.exec("update event_admission_settings set guest_list_enabled=false where event_id=51;set role service_role");
  for(let i=0;i<15;i++)assert.equal((await join('Fixture Party '+i,'party'+i+'@example.test',6)).outcome,'confirmed');
  assert.equal((await join('Too large','full@example.test',5)).outcome,'party_too_large');
  assert.equal((await join('Last Party','last@example.test',4)).outcome,'confirmed');assert.equal((await capacity()).state,'full');assert.equal(Number((await capacity()).reserved_people),100);const print=await one(db,'select * from nye_paid_priority_print_snapshot()');assert.equal(Number(print.attendees),100);assert.ok(print.print_rows.every(r=>Object.keys(r).sort().join(',')==='name,partySize'));
  assert.equal((await join('Extra Person','extra@example.test',1)).outcome,'full');
  const gateKey=randomUUID();
  const entry=(id,people,amount,pay,request=gateKey,by=actor)=>one(db,'select * from record_nye_paid_priority_entry($1,$2,$3,$4,$5,$6,null)',[request,id,people,amount,pay,by]);
  assert.equal((await entry(reserved.confirmation_code,2,0,null)).outcome,'invalid');
  assert.equal((await entry(reserved.confirmation_code,2,4000,'cash')).outcome,'recorded');
  assert.equal((await entry(reserved.confirmation_code,2,4000,'cash')).outcome,'already_recorded');
  assert.equal((await entry(reserved.confirmation_code,2,4000,'cash',gateKey,randomUUID())).outcome,'conflict');
  assert.equal((await entry(randomUUID(),2,4000,'cash',gateKey)).outcome,'conflict');
  assert.equal((await entry(reserved.confirmation_code,5,10000,'cash',randomUUID())).outcome,'party_limit');
  assert.equal((await entry(reserved.confirmation_code,4,8000,'cash',randomUUID())).outcome,'recorded');
  assert.equal((await one(db,"select * from record_nye_gate_entry($1,$2,3,0,null,$3,null)",[randomUUID(),comp,actor])).outcome,'recorded');
  const walk=randomUUID();assert.equal((await one(db,"select * from record_nye_gate_entry($1,null,1,2000,'cash',$2,null)",[walk,actor])).outcome,'recorded');
  assert.equal((await entry(reserved.confirmation_code,1,2000,'cash',walk)).outcome,'conflict');
  const summary=await one(db,'select * from nye_gate_summary()');assert.equal(Number(summary.admitted),10);assert.equal(Number(summary.complimentary),3);assert.equal(Number(summary.paid),7);assert.equal(Number(summary.total_jmd),14000);
  assert.equal(Number((await one(db,'select count(*) n from nye_paid_priority_admissions where priority_used')).n),2);
  assert.equal(Number((await one(db,'select count(*) n from nye_gate_email_optins')).n),0);
 }finally{await db.close();}
});
test('after priority cutoff, new paid reservations closed but existing paid reservation may be linked to real gate entry without priority',async()=>{
 const {db}=await fixture(true);
 try{
  await db.exec("insert into nye_paid_priority_settings(event_id,enabled) values(51,true);update event_admission_settings set guest_list_enabled=false where event_id=51");
  const id=(await one(db,"insert into nye_paid_priority_reservations(request_key,name,email,party_size) values($1,'Fixture Paid','paid@example.test',1) returning id",[randomUUID()])).id;
  assert.equal((await one(db,'select * from nye_paid_priority_capacity()')).state,'closed');
  assert.equal((await one(db,"select * from join_nye_paid_priority('Another Person','new@example.test',$1,1)",[randomUUID()])).outcome,'closed');
  const r=await one(db,"select * from record_nye_paid_priority_entry($1,$2,1,2000,'cash',$3,null)",[randomUUID(),id,randomUUID()]);
  assert.equal(r.outcome,'recorded');assert.equal((await one(db,'select priority_used from nye_paid_priority_admissions')).priority_used,false);
 }finally{await db.close();}
});
