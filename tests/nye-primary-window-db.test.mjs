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

test('dual cap activation and 3pm terminal closure: paid remains intact, direct and total separately bounded',async()=>{
 const {db}=await fixture();
 try {
 const migration=file('20261230001400_nye_primary_rsvp_window.sql');
 const activation=readFileSync('docs/nye-primary-rsvp-window-activate-approved.sql','utf8');
 const join=async(i,party)=>one(db,'select * from join_event_guest_list(51,$1,$2,$3,$4)', ['Direct guest '+i,'direct'+i+'@example.test',randomUUID(),party]);
 const paid=async(i,party)=>one(db,'select * from join_nye_paid_priority($1,$2,$3,$4)',['Paid guest '+i,'paid'+i+'@example.test',randomUUID(),party]);
 const capacity=()=>one(db,'select * from nye_guest_capacity()');
 const paidcap=()=>one(db,'select * from nye_paid_priority_capacity()');
 await db.exec(readFileSync('docs/nye-paid-priority-enable-approved.sql','utf8'));
 await db.exec("update event_admission_settings set guest_list_enabled=false where event_id=51");
 assert.equal((await paid(1,6)).outcome,'confirmed');
 const priorPaid=(await db.query('select * from nye_paid_priority_reservations')).rows;
 const priorComp=(await db.query('select * from event_guest_list_entries')).rows;
 await db.exec(migration);
 assert.equal((await capacity()).guest_list_state,'closed');
 await assert.rejects(db.exec("update event_admission_settings set guest_limit=150 where event_id=51"),/cannot exceed 100/i);
 await db.exec(activation);
 assert.deepEqual((await db.query('select * from nye_paid_priority_reservations')).rows,priorPaid);
 assert.deepEqual((await db.query('select * from event_guest_list_entries')).rows,priorComp);
 assert.equal((await capacity()).guest_list_state,'open');
 assert.equal((await paidcap()).state,'waiting');
 assert.equal((await paid(2,1)).outcome,'waiting');
 for(let i=0;i<99;i++)assert.equal((await join(i,1)).outcome,'confirmed');
 assert.equal(Number((await capacity()).reservations),100);
 assert.equal(Number((await capacity()).attendees),102);
 assert.equal((await capacity()).guest_list_state,'full');
 assert.equal((await join(100,1)).outcome,'full');
 assert.equal((await paidcap()).state,'open');
 assert.equal((await paid(2,1)).outcome,'confirmed');
 assert.equal((await one(db,"select * from nye_admin_add_rsvp($1,$2,'New Guest','manual@example.test',1)",[randomUUID(),randomUUID()])).outcome,'full');
 await assert.rejects(db.exec("update event_admission_settings set guest_limit=151 where event_id=51"),/approved dual capacity/i);
 await assert.rejects(db.exec("update event_admission_settings set guest_list_closes_at='2026-12-31 20:01Z' where event_id=51"),/approved dual capacity/i);
 await db.exec("update event_admission_settings set guest_list_closes_at=clock_timestamp()-interval '1 minute' where event_id=51");
 assert.equal((await capacity()).guest_list_state,'closed');
 assert.equal((await join(101,1)).outcome,'closed');
 assert.equal((await one(db,"select * from nye_admin_add_rsvp($1,$2,'New Guest','manual@example.test',1)",[randomUUID(),randomUUID()])).outcome,'closed');
 assert.equal((await paidcap()).state,'open');
 } finally {await db.close();}
});
test('headcount cap closes before direct row count',async()=>{
 const {db}=await fixture();
 try{
 await db.exec(readFileSync('docs/nye-paid-priority-enable-approved.sql','utf8'));
 await db.exec(file('20261230001400_nye_primary_rsvp_window.sql'));
 await db.exec(readFileSync('docs/nye-primary-rsvp-window-activate-approved.sql','utf8'));
 const join=async(i,party)=>one(db,'select * from join_event_guest_list(51,$1,$2,$3,$4)', ['Direct guest '+i,'direct'+i+'@example.test',randomUUID(),party]);
 for(let i=0;i<24;i++)assert.equal((await join(i,6)).outcome,'confirmed');
 assert.equal((await join(25,4)).outcome,'party_too_large');
 assert.equal((await join(26,3)).outcome,'confirmed');
 const cap=await one(db,'select * from nye_guest_capacity()');
 assert.equal(Number(cap.attendees),150);
 assert.equal(Number(cap.reservations),26);
 assert.equal(cap.guest_list_state,'full');
 assert.equal((await join(27,1)).outcome,'full');
 assert.equal((await one(db,'select * from nye_paid_priority_capacity()')).state,'open');
 }finally{await db.close();}
});
test('terminal 3pm policy is enforced on DB clock even if stale clients keep public list enabled',async()=>{
 const {db}=await fixture();
 try{
 const shifted=new Date(Date.now()+3000).toISOString();
 const shift=s=>s.replaceAll('2026-12-31 20:00:00+00',shifted);
 await db.exec(readFileSync('docs/nye-paid-priority-enable-approved.sql','utf8'));
 await db.exec(shift(file('20261230001400_nye_primary_rsvp_window.sql')));
 await db.exec(shift(readFileSync('docs/nye-primary-rsvp-window-activate-approved.sql','utf8')));
 const k=randomUUID(),add=()=>one(db,"select * from join_event_guest_list(51,'Test Guest','cutoff@example.test',$1,2)",[k]);
 const before=await add();assert.equal(before.outcome,'confirmed');
 await new Promise(r=>setTimeout(r,3200));
 assert.equal((await one(db,'select * from nye_guest_capacity()')).guest_list_state,'closed');
 assert.deepEqual(await add(),before);
 assert.equal((await one(db,"select * from join_event_guest_list(51,'Later Guest','later@example.test',$1,1)",[randomUUID()])).outcome,'closed');
 assert.equal((await one(db,"select * from nye_admin_add_rsvp($1,$2,'Later Guest','later@example.test',1)",[randomUUID(),randomUUID()])).outcome,'closed');
 assert.equal((await one(db,'select * from nye_paid_priority_capacity()')).state,'open');
 await assert.rejects(db.exec('update event_admission_settings set guest_list_enabled=true where event_id=51'),/approved dual capacity/i);
 }finally{await db.close();}
});
