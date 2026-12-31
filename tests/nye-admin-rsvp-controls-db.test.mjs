import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
test('NYE standalone controls preserve existing settings; authorized atomic settings, manual and printable list',async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.events(id integer primary key,event_date date not null); grant usage on schema public to service_role,authenticated,anon; grant select on events to service_role; insert into events values(51,'2026-12-31'),(50,'2026-12-24')");
  await db.exec(readFileSync('supabase/migrations/20261206_holiday_guest_list.sql','utf8'));
  await db.exec("insert into event_admission_settings(event_id,guest_limit,guest_list_enabled,guest_list_closes_at) values(51,100,true,'2026-12-31 23:00Z'),(50,5,true,'2027-01-01 02:00Z')");
  for(const file of ['20261230000100_nye_rsvp_confirmation_receipts.sql','20261230000200_nye_rsvp_staff_management.sql','20261230000300_nye_table_reservations.sql','20261230000400_nye_party_reservations.sql'])await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
  const existing=randomUUID();
  await db.query("insert into event_guest_list_entries(id,event_id,request_key,name,email,party_size) values($1,51,$2,'Existing Guest','old@example.test',3)",[existing,randomUUID()]);
  await db.query("insert into event_guest_list_entries(event_id,request_key,name,email) values(50,$1,'Other event','other@example.test')",[randomUUID()]);
  const before=(await db.query("select * from event_admission_settings order by event_id")).rows;
  const guests=(await db.query("select * from event_guest_list_entries order by event_id")).rows;
  await db.exec(readFileSync('supabase/migrations/20261230001200_nye_admin_rsvp_controls.sql','utf8'));
  assert.deepEqual((await db.query("select * from event_admission_settings order by event_id")).rows,before);
  assert.deepEqual((await db.query("select * from event_guest_list_entries order by event_id")).rows,guests);
  for(const f of ['nye_rsvp_admin_snapshot(boolean)','nye_admin_configure_rsvp(uuid,integer,boolean,timestamptz,integer,boolean,timestamptz)','nye_admin_add_rsvp(uuid,uuid,text,text,integer)']){
   for(const role of ['anon','authenticated','service_role'])assert.equal((await db.query("select has_function_privilege($1,$2,'execute') allowed",[role,'public.'+f])).rows[0].allowed,role==='service_role');
  }
  await db.exec('set role service_role');
  const actor=randomUUID(), key=randomUUID();
  const cutoff='2026-12-31T23:00:00Z',later='2027-01-01T01:00:00Z';
  const configure=async(expectedLimit,expectedEnabled,expectedCutoff,limit,enabled,end)=>(await db.query('select * from nye_admin_configure_rsvp($1,$2,$3,$4,$5,$6,$7)',[actor,expectedLimit,expectedEnabled,expectedCutoff,limit,enabled,end])).rows[0].outcome;
  const add=async(name,email,size,requestKey=randomUUID(),by=actor)=>(await db.query('select * from nye_admin_add_rsvp($1,$2,$3,$4,$5)',[by,requestKey,name,email,size])).rows[0];
  const snapshot=async(print)=>(await db.query('select * from nye_rsvp_admin_snapshot($1)',[print])).rows[0];
  const publicCapacity=async()=>(await db.query('select * from nye_guest_capacity()')).rows[0];
  assert.equal((await snapshot(false)).guest_limit,100);assert.equal((await snapshot(false)).print_rows,null);assert.equal(Number((await snapshot(false)).attendees),3);
  assert.equal(await configure(100,true,cutoff,2,true,cutoff),'below_booked');
  assert.equal(await configure(100,true,cutoff,5,false,cutoff),'changed');assert.equal((await publicCapacity()).guest_list_state,'closed');
  assert.equal(await configure(100,true,cutoff,5,true,later),'stale');
  assert.equal((await add('Added Guest','manual@example.test',2,key)).outcome,'confirmed');
  const receipt=await add('Added Guest','manual@example.test',2,key);assert.equal(receipt.outcome,'confirmed');assert.equal(receipt.confirmed_party_size,2);
  assert.equal((await add('Added Guest','manual@example.test',2,key,randomUUID())).outcome,'duplicate');
  assert.equal((await add('Added Guest','manual@example.test',1,key)).outcome,'duplicate');
  assert.equal((await add('Duplicate','manual@example.test',1)).outcome,'duplicate');
  assert.equal((await add('Too Many','full@example.test',1)).outcome,'full');
  assert.equal(await configure(5,false,cutoff,7,true,later),'changed');
  assert.equal(await configure(5,false,cutoff,7,true,later),'already_current');
  assert.equal((await publicCapacity()).guest_list_state,'open');
  const join=(await db.query("select * from join_event_guest_list(51,'Public Guest','public@example.test',$1,2)",[randomUUID()])).rows[0];assert.equal(join.outcome,'confirmed');
  assert.equal((await publicCapacity()).guest_list_state,'full');
  const printed=await snapshot(true);assert.equal(Number(printed.attendees),7);assert.equal(Number(printed.reservations),3);
  assert.deepEqual(printed.print_rows,[{name:'Added Guest',partySize:2},{name:'Existing Guest',partySize:3},{name:'Public Guest',partySize:2}]);
  const manual=(await db.query('select edited_at,created_at from event_guest_list_entries where id=$1',[receipt.confirmation_code])).rows[0];assert.deepEqual(manual.edited_at,manual.created_at);
  assert.equal(Number((await db.query('select count(*) n from nye_manual_rsvp_audit')).rows[0].n),1);assert.equal(Number((await db.query('select count(*) n from nye_admission_settings_audit')).rows[0].n),2);
  assert.equal(await configure(7,true,later,7,true,'2027-01-01T04:00:00Z'),'invalid');
  assert.deepEqual((await db.query('select * from event_admission_settings where event_id=50')).rows,[before[0]]);
  assert.equal((await db.query('select count(*) n from nye_rsvp_confirmation_receipts')).rows[0].n,0);
  await assert.rejects(db.query("delete from nye_manual_rsvp_audit"),/permission denied/i);
 }finally{await db.close();}
});
