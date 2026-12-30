// Disposable PostgreSQL WASM fixture. Point PGLITE_MODULE at a locally installed @electric-sql/pglite module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite }=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const guest='27ee4b69-00d8-441f-8810-f3ab40dac020', other='1b746355-8d9d-413b-9952-4e06653363cf', actor='6ddfc477-0399-4887-b9a5-4cc586e86f3a';
test('actual SQL migration: access, validation, serialized revisions, receipt and retry invariants',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create table public.events(id integer primary key,event_date date not null);
      create table public.event_guest_list_entries(id uuid primary key,event_id integer references public.events(id),cancelled_at timestamptz);
      grant usage on schema public to service_role,authenticated,anon;
      grant select on public.events,public.event_guest_list_entries to service_role;
      insert into public.events values(51,'2026-12-31'),(50,'2026-12-24');
      insert into public.event_guest_list_entries(id,event_id) values('${guest}',51),('${other}',50)`);
    // Run exact committed migration against the disposable pre-event database.
    const migration=readFileSync('supabase/migrations/20261230000300_nye_table_reservations.sql','utf8');
    await db.exec(migration);
    const has=async(role,table,priv)=>(await db.query('select has_table_privilege($1,$2,$3) as allowed',[role,table,priv])).rows[0].allowed;
    for(const role of ['anon','authenticated']){
      for(const priv of ['SELECT','INSERT','UPDATE','DELETE'])assert.equal(await has(role,'public.nye_table_reservations',priv),false);
      for(const fn of ['public.prepare_nye_table_reservation(uuid,integer,integer,uuid,text,boolean)','public.accept_nye_table_reservation_email(uuid,integer,text)']) assert.equal((await db.query('select has_function_privilege($1,$2,$3) as allowed',[role,fn,'EXECUTE'])).rows[0].allowed,false);
    }
    assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.nye_table_reservations'::regclass")).rows[0].relrowsecurity,true);
    assert.equal(await has('service_role','public.nye_table_reservations','DELETE'),false);
    assert.equal(await has('service_role','public.nye_table_reservations','SELECT'),true);
    await db.exec('set role service_role;');
    async function prepare(id=guest,rev=0,size=3,action='confirm',avail=true){
      return (await db.query('select * from public.prepare_nye_table_reservation($1,$2,$3,$4,$5,$6)',[id,rev,size,actor,action,avail])).rows[0];
    }
    assert.equal((await prepare(other)).outcome,'not_found');
    assert.equal((await prepare(guest,0,0)).outcome,'invalid');
    assert.equal((await prepare(guest,0,101)).outcome,'invalid');
    assert.equal((await prepare(guest,0,3,'confirm',false)).outcome,'availability_required');
    const first=await prepare();assert.equal(first.outcome,'send');assert.equal(first.booking_revision,1);assert.equal(first.booking_party_size,3);
    assert.equal((await prepare()).outcome,'stale');
    assert.equal((await prepare(guest,1,3)).outcome,'pending_retry');
    assert.equal((await prepare(guest,1,5)).outcome,'pending_retry');
    assert.equal((await prepare(guest,1,3,'retry')).outcome,'send');
    const accepted=async(provider)=>(await db.query('select * from public.accept_nye_table_reservation_email($1,$2,$3)',[guest,1,provider])).rows;
    const receipt=await accepted('synthetic-provider');assert.equal(receipt.length,1);assert.ok(receipt[0].receipt_accepted_at);
    assert.deepEqual(await accepted('synthetic-provider'),receipt);
    assert.deepEqual(await accepted('different-provider-id'),[]);
    assert.equal((await prepare(guest,1,3,'retry')).outcome,'already_accepted');
    assert.equal((await prepare(guest,1,3)).outcome,'already_accepted');
    const second=await prepare(guest,1,5);assert.equal(second.outcome,'send');assert.equal(second.booking_revision,2);assert.equal(second.booking_party_size,5);
    assert.equal((await prepare(guest,1,8)).outcome,'stale');
    assert.deepEqual((await db.query("select revision,party_size from public.nye_table_reservations order by revision")).rows,[{revision:1,party_size:3},{revision:2,party_size:5}]);
    await assert.rejects(db.query('update public.nye_table_reservations set party_size=9 where guest_id=$1',[guest]),/permission denied/i);
    await db.exec('reset role');
    await db.query("update public.nye_table_reservations set first_attempt_at=clock_timestamp()-interval '23 hours 1 minute' where guest_id=$1 and revision=2",[guest]);
    await db.exec('set role service_role');
    assert.equal((await prepare(guest,2,5,'retry')).outcome,'review');
    await db.exec('reset role');
    await db.query('update public.event_guest_list_entries set cancelled_at=clock_timestamp() where id=$1',[guest]);
    await db.exec('set role service_role');
    assert.equal((await prepare(guest,2,5,'retry')).outcome,'not_found');
    await db.exec('reset role');
    // Unauthorized roles cannot read/write or invoke RPC.
    await db.exec('set role authenticated');
    await assert.rejects(db.query("select * from public.nye_table_reservations"),/permission denied/i);
    await assert.rejects(db.query('select * from public.prepare_nye_table_reservation($1,$2,$3,$4,$5,$6)',[guest,2,5,actor,'retry',false]),/permission denied/i);
  }finally{await db.close();}
});
