import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite }=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
test('optional dedicated RSVP receipt migration: service-only append, validated unique hash/provider ID and event restriction',async()=>{
  const db=new PGlite();
  try{
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.events(id integer primary key); insert into events values (51),(50); grant usage on schema public to service_role,authenticated,anon;");
    await db.exec(readFileSync('supabase/migrations/20261230000100_nye_rsvp_confirmation_receipts.sql','utf8'));
    for(const role of ['anon','authenticated']) {
      assert.equal((await db.query("select has_table_privilege($1,'public.nye_rsvp_confirmation_receipts','SELECT') as allowed",[role])).rows[0].allowed,false);
      assert.equal((await db.query("select has_table_privilege($1,'public.nye_rsvp_confirmation_receipts','INSERT') as allowed",[role])).rows[0].allowed,false);
    }
    assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.nye_rsvp_confirmation_receipts'::regclass")).rows[0].relrowsecurity,true);
    await db.exec("set role service_role");
    const insert=(key,event,id)=>db.query("insert into public.nye_rsvp_confirmation_receipts(receipt_key,event_id,provider_message_id) values ($1,$2,$3)",[key,event,id]);
    const a='a'.repeat(64),b='b'.repeat(64);
    await insert(a,51,'synthetic-one');
    await assert.rejects(insert(a,51,'synthetic-two'),/duplicate key/);
    await assert.rejects(insert(b,51,'synthetic-one'),/duplicate key/);
    await assert.rejects(insert('not-a-hash',51,'synthetic-three'),/check constraint/);
    await assert.rejects(insert(b,50,'synthetic-three'),/check constraint/);
    await assert.rejects(insert(b,51,''),/check constraint/);
    await assert.rejects(db.query("delete from public.nye_rsvp_confirmation_receipts"),/permission denied/);
    assert.deepEqual((await db.query("select receipt_key,event_id,provider_message_id from public.nye_rsvp_confirmation_receipts")).rows,[{receipt_key:a,event_id:51,provider_message_id:'synthetic-one'}]);
  } finally { await db.close(); }
});
