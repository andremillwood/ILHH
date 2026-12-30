import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const migration=readFileSync('supabase/migrations/20261230000500_nye_gate_admissions.sql','utf8');
async function fixture(phase){
 const db=new PGlite();
 await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.events(id integer primary key,event_date date not null); grant usage on schema public to service_role,authenticated,anon; grant select on events to service_role; insert into events values(51,'2026-12-31'),(50,'2026-12-24')");
 await db.exec(readFileSync('supabase/migrations/20261206_holiday_guest_list.sql','utf8'));
 await db.exec("insert into event_admission_settings(event_id,guest_limit,guest_list_enabled,guest_list_closes_at) values(51,60,true,'2027-01-01 02:00Z'),(50,60,true,'2027-01-01 02:00Z')");
 for(const file of ['20261230000200_nye_rsvp_staff_management.sql','20261230000400_nye_party_reservations.sql'])await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
 const g=randomUUID(),cancelled=randomUUID(),other=randomUUID();
 for(const [id,event,email,size] of [[g,51,'party@example.test',6],[cancelled,51,'cancel@example.test',1],[other,50,'other@example.test',1]])await db.query("insert into public.event_guest_list_entries(id,event_id,request_key,name,email,party_size) values($1,$2,$3,'Fixture Guest',$4,$5)",[id,event,randomUUID(),email,size]);
 await db.query("update event_guest_list_entries set cancelled_at=now(),cancelled_by=$1 where id=$2",[randomUUID(),cancelled]);
 // Fixture clock only: shift the three exact literals, preserving all production comparisons.
 const minutes={before:[-30,30,120],after:[-90,-30,120],closed:[30,60,120]}[phase];
 const literals=['2027-01-01 02:00:00+00','2027-01-01 03:00:00+00','2027-01-01 07:00:00+00'];
 let sql=migration;for(let i=0;i<3;i++)sql=sql.replaceAll(literals[i],new Date(Date.now()+minutes[i]*60000).toISOString());await db.exec(sql);
 return {db,g,cancelled,other};
}
const sig='public.record_nye_gate_entry(uuid,uuid,integer,integer,text,uuid,text)';
async function record(db,{key=randomUUID(),guest=null,headcount=1,amount=2000,pay='cash',actor,email=null}){return (await db.query('select * from public.record_nye_gate_entry($1,$2,$3,$4,$5,$6,$7)',[key,guest,headcount,amount,pay,actor,email])).rows[0]}
test('complimentary party check-in is serialized, bounded and idempotent; paid walk-in and consensual email capture separate',async()=>{
 const {db,g,cancelled,other}=await fixture('before');const actor=randomUUID();
 try{
 for(const role of ['anon','authenticated','service_role']){
  assert.equal((await db.query("select has_function_privilege($1,$2,'execute') allowed",[role,sig])).rows[0].allowed,role==='service_role');
  assert.equal((await db.query("select has_table_privilege($1,'public.nye_gate_entries','insert') allowed",[role])).rows[0].allowed,false);
  assert.equal((await db.query("select has_table_privilege($1,'public.nye_gate_email_optins','select') allowed",[role])).rows[0].allowed,role==='service_role');
 }
 await db.exec('set role service_role');
 const key=randomUUID();
 const original={key,guest:g,headcount:2,amount:0,pay:null,actor};
 assert.equal((await record(db,original)).outcome,'recorded');
 assert.equal((await record(db,original)).outcome,'already_recorded');
 assert.equal((await record(db,{...original,headcount:3})).outcome,'conflict');
 assert.equal((await record(db,{...original,actor:randomUUID()})).outcome,'conflict');
 assert.equal((await record(db,{guest:g,headcount:5,amount:0,pay:null,actor})).outcome,'party_limit');
 assert.equal((await record(db,{guest:g,headcount:4,amount:0,pay:null,actor})).outcome,'recorded');
 assert.equal((await record(db,{guest:g,amount:0,pay:null,actor})).outcome,'party_limit');
 for(const guest of [cancelled,other,randomUUID()])assert.equal((await record(db,{guest,amount:0,pay:null,actor})).outcome,'not_found');
 assert.equal((await record(db,{amount:0,pay:null,actor})).outcome,'price_changed');
 assert.equal((await record(db,{headcount:2,amount:4000,pay:'card',actor,email:'Guest@Example.test'})).outcome,'recorded');
 const paidKey=randomUUID();const paid={key:paidKey,headcount:1,amount:2000,pay:'transfer',actor,email:'guest@example.test'};
 assert.equal((await record(db,paid)).outcome,'recorded');assert.equal((await record(db,paid)).outcome,'already_recorded');
 assert.equal((await record(db,{...paid,email:'different@example.test'})).outcome,'conflict');
 assert.equal((await record(db,{actor,amount:2000,pay:'cash'})).outcome,'recorded');
 const s=(await db.query('select * from public.nye_gate_summary()')).rows[0];assert.equal(Number(s.admitted),10);assert.equal(Number(s.complimentary),6);assert.equal(Number(s.paid),4);assert.equal(Number(s.total_jmd),8000);assert.equal(Number(s.card_jmd),4000);assert.equal(Number(s.transfer_jmd),2000);assert.equal(Number(s.cash_jmd),2000);assert.equal(Number(s.opt_ins),1);
 assert.equal(Number((await db.query("select count(*) n from public.nye_gate_email_optins")).rows[0].n),2);
 assert.equal(Number((await db.query("select count(*) n from public.event_guest_list_entries")).rows[0].n),3);
 await assert.rejects(db.query("delete from public.nye_gate_entries"),/permission denied/);
 }finally{await db.close()}
});
test('after 10PM RSVP must pay, closed event rejects writes, invalid cash evidence rejected',async()=>{
 const a=await fixture('after');const actor=randomUUID();
 try{const b=await record(a.db,{guest:a.g,headcount:2,amount:0,pay:null,actor});assert.equal(b.outcome,'price_changed');assert.equal(b.amount_jmd,4000);
 assert.equal((await record(a.db,{guest:a.g,headcount:2,amount:4000,pay:null,actor})).outcome,'invalid');
 assert.equal((await record(a.db,{guest:a.g,headcount:2,amount:4000,pay:'cash',actor})).outcome,'recorded');
 assert.equal((await record(a.db,{headcount:21,actor})).outcome,'invalid');
 assert.equal((await record(a.db,{actor,email:'bad'})).outcome,'invalid');
 }finally{await a.db.close()}
 const c=await fixture('closed');try{assert.equal((await record(c.db,{actor})).outcome,'closed');assert.equal(Number((await c.db.query('select * from public.nye_gate_summary()')).rows[0].admitted),0);}finally{await c.db.close();}
});
