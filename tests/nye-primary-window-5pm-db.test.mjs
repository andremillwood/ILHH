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


test('5pm extension changes only approved window and event cutoff, preserves all comp/paid rows and caps', async()=>{
 const {db}=await fixture();
 try{
 await db.exec(readFileSync('docs/nye-paid-priority-enable-approved.sql','utf8'));
 await db.exec("update event_admission_settings set guest_list_enabled=false where event_id=51");
 const paid=await one(db,"select * from join_nye_paid_priority('Fixture Paid','paid@example.test',$1,4)",[randomUUID()]);assert.equal(paid.outcome,'confirmed');
 await db.exec(file('20261230001400_nye_primary_rsvp_window.sql'));
 await db.exec(readFileSync('docs/nye-primary-rsvp-window-activate-approved.sql','utf8'));
 const priorComp=(await db.query('select * from public.event_guest_list_entries')).rows;
 const priorPaid=(await db.query('select * from public.nye_paid_priority_reservations')).rows;
 await db.exec(file('20261230001500_nye_primary_rsvp_extend_cutoff.sql'));
 const cfg=await one(db,"select primary_limit,people_limit,cutoff::text,guest_limit,guest_list_closes_at::text,guest_list_enabled from public.nye_primary_rsvp_window w join public.event_admission_settings s using(event_id) where event_id=51");
 assert.equal(cfg.primary_limit,100);assert.equal(cfg.people_limit,150);assert.match(cfg.cutoff,/2026-12-31 22:00:00/);assert.match(cfg.guest_list_closes_at,/2026-12-31 22:00:00/);assert.equal(cfg.guest_limit,150);assert.equal(cfg.guest_list_enabled,true);
 assert.deepEqual((await db.query('select * from public.event_guest_list_entries')).rows,priorComp);assert.deepEqual((await db.query('select * from public.nye_paid_priority_reservations')).rows,priorPaid);
 assert.equal((await one(db,'select * from nye_paid_priority_capacity()')).state,'waiting');
 await assert.rejects(db.exec("update event_admission_settings set guest_list_closes_at='2026-12-31 22:01Z' where event_id=51"),/approved cutoff/i);
 await assert.rejects(db.exec("update nye_primary_rsvp_window set cutoff='2026-12-31 23:00Z' where event_id=51"),/check constraint/i);
 }finally{await db.close();}
});
test('5pm supersedes old 3pm; terminal cap enforced after new cutoff',async()=>{
 const {db}=await fixture();
 try{
 const old=new Date(Date.now()+3500).toISOString(),next=new Date(Date.now()+7500).toISOString();
 const shift=s=>s.replaceAll('2026-12-31 20:00:00+00',old).replaceAll('2026-12-31 22:00:00+00',next);
 await db.exec(readFileSync('docs/nye-paid-priority-enable-approved.sql','utf8'));
 await db.exec(shift(file('20261230001400_nye_primary_rsvp_window.sql')));
 await db.exec(shift(readFileSync('docs/nye-primary-rsvp-window-activate-approved.sql','utf8')));
 await db.exec(shift(file('20261230001500_nye_primary_rsvp_extend_cutoff.sql')));
 await new Promise(r=>setTimeout(r,Math.max(0,Date.parse(old)-Date.now()+150)));
 assert.equal((await one(db,'select * from nye_guest_capacity()')).guest_list_state,'open');
 await new Promise(r=>setTimeout(r,Math.max(0,Date.parse(next)-Date.now()+150)));
 assert.equal((await one(db,'select * from nye_guest_capacity()')).guest_list_state,'closed');
 assert.equal((await one(db,'select * from nye_paid_priority_capacity()')).state,'open');
 assert.equal((await one(db,"select * from join_event_guest_list(51,'Late Guest','late@example.test',$1,1)",[randomUUID()])).outcome,'closed');
 }finally{await db.close();}
});
