import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
test('party size admission capacity, retry, cancellation, legacy compatibility, ACL and no modification of existing reservations',async()=>{
const db=new PGlite();
try{
await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.events(id integer primary key,event_date date not null); grant usage on schema public to service_role,authenticated,anon; grant select on events to service_role; insert into events values(51,'2026-12-31'),(50,'2026-12-24')");
await db.exec(readFileSync('supabase/migrations/20261206_holiday_guest_list.sql','utf8'));
const old= randomUUID(), oldKey=randomUUID();
await db.query("insert into event_admission_settings(event_id,guest_limit,guest_list_enabled,guest_list_closes_at) values (51,8,true,'2027-01-01 02:00Z'), (50,3,true,'2027-01-01 02:00Z')");
await db.query("insert into event_guest_list_entries(id,event_id,request_key,name,email) values($1,51,$2,'Existing Guest','existing@example.test')",[old,oldKey]);
for(const file of ['20261230000100_nye_rsvp_confirmation_receipts.sql','20261230000200_nye_rsvp_staff_management.sql','20261230000300_nye_table_reservations.sql','20261230000400_nye_party_reservations.sql'])await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
const check=async()=> (await db.query('select * from public.nye_guest_capacity()')).rows[0];
for(const f of ['public.nye_guest_capacity()','public.join_event_guest_list(integer,text,text,uuid,integer)','public.join_event_guest_list(integer,text,text,uuid)']){
 for(const role of ['anon','authenticated'])assert.equal((await db.query('select has_function_privilege($1,$2,\'execute\') allowed',[role,f])).rows[0].allowed,false);
 assert.equal((await db.query("select has_function_privilege('service_role',$1,'execute') allowed",[f])).rows[0].allowed,true);
}
await db.exec('set role service_role');
assert.equal((await db.query("select party_size from event_guest_list_entries where id=$1",[old])).rows[0].party_size,1);
let c=await check();assert.equal(Number(c.attendees),1);assert.equal(c.available_party_size,6);
const join=async(email,size,key=randomUUID(),event=51)=>(await db.query("select * from public.join_event_guest_list($1,'Party Guest',$2,$3,$4)",[event,email,key,size])).rows[0];
const key=randomUUID();
for(const size of [0,7,null])assert.equal((await join('bad@example.test',size)).outcome,'invalid');
assert.equal((await join('other@example.test',2,randomUUID(),50)).outcome,'invalid');
const group=await join('group@example.test',6,key);assert.equal(group.outcome,'confirmed');assert.equal(group.confirmed_party_size,6);
assert.deepEqual(await join('group@example.test',2,key),group);
assert.equal((await join('group@example.test',1)).outcome,'unconfirmed');
assert.equal((await join('another@example.test',1,key)).outcome,'unconfirmed');
assert.equal((await join('too-large@example.test',2)).outcome,'party_too_large');
c=await check();assert.equal(Number(c.reservations),2);assert.equal(Number(c.attendees),7);assert.equal(c.available_party_size,1);assert.equal(c.guest_list_state,'open');
const single=(await db.query("select * from public.join_event_guest_list(51,'One More','single@example.test',$1)",[randomUUID()])).rows[0];assert.equal(single.outcome,'confirmed');
assert.equal((await join('full@example.test',1)).outcome,'full');assert.equal((await check()).guest_list_state,'full');
const cancelled=(await db.query("select * from public.manage_nye_rsvp_revision($1,1,$2,'cancel',null,null,true)",[group.confirmation_code,randomUUID()])).rows[0];assert.equal(cancelled.outcome,'cancelled');
assert.equal((await join('group@example.test',6,key)).outcome,'unconfirmed');
c=await check();assert.equal(Number(c.attendees),2);assert.equal(c.available_party_size,6);
assert.equal((await join('last@example.test',6)).outcome,'confirmed');assert.equal(Number((await check()).attendees),8);
await assert.rejects(db.query("update event_guest_list_entries set party_size=6 where id=$1",[old]),/permission denied/);
}finally{await db.close()}
});
