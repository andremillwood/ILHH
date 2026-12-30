import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const user='97138774-5365-4c80-bc29-827eb8eabf6c', guest='2c4e4d1b-65fb-420d-8c09-8f10574d09af', guest2='2c4e4d1b-65fb-420d-8c09-8f10574d09ae', other='2c4e4d1b-65fb-420d-8c09-8f10574d09ad';
const request='ae9ce044-7978-4597-b8fd-af677e14530b', request2='ae9ce044-7978-4597-b8fd-af677e14530c', request3='ae9ce044-7978-4597-b8fd-af677e14530d', request4='ae9ce044-7978-4597-b8fd-af677e14530e';
test('actual disposable SQL: revision, cancellation, capacity, audit and ACL invariants',async()=>{
  const db=new PGlite();
  try{
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.events(id integer primary key,event_date date not null); grant usage on schema public to service_role,authenticated,anon; grant select on public.events to service_role; insert into events values(51,'2026-12-31'),(50,'2026-12-24')");
    await db.exec(readFileSync('supabase/migrations/20261206_holiday_guest_list.sql','utf8'));
    await db.exec(`insert into event_admission_settings(event_id,guest_limit,guest_list_enabled,guest_list_closes_at) values(51,2,true,'2027-01-01 02:00:00+00'),(50,2,true,'2027-01-01 02:00:00+00');
      insert into event_guest_list_entries(id,event_id,request_key,name,email) values ('${guest}',51,'${request}','A Name','a@real-domain.com'),('${guest2}',51,'${request2}','B Name','b@real-domain.com'),('${other}',50,'${request3}','Other Event','c@real-domain.com');`);
    for(const file of ['20261230000100_nye_rsvp_confirmation_receipts.sql','20261230000200_nye_rsvp_staff_management.sql','20261230000300_nye_table_reservations.sql']) await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
    for(const role of ['anon','authenticated']){
      const result=await db.query("select has_function_privilege($1,'public.manage_nye_rsvp_revision(uuid,integer,uuid,text,text,text,boolean)','execute') as allowed",[role]);
      assert.equal(result.rows[0].allowed,false);
      const table=await db.query("select has_table_privilege($1,'public.nye_rsvp_audit','select') as allowed",[role]);assert.equal(table.rows[0].allowed,false);
    }
    await db.exec("set role service_role");
    const change=async(id,rev,action,name,email,confirm=false)=>(await db.query("select * from public.manage_nye_rsvp_revision($1,$2,$3,$4,$5,$6,$7)",[id,rev,user,action,name,email,confirm])).rows[0].outcome;
    const join=async(email,k)=>(await db.query("select * from public.join_event_guest_list(51,'A Guest',$1,$2)",[email,k])).rows[0];
    assert.equal(await change(other,1,'edit','Wrong',null),'not_found');
    assert.equal(await change(guest,1,'edit','Name Changed',null),'changed');
    assert.equal(await change(guest,1,'edit','Stale Revision',null),'stale');
    assert.equal(await change(guest,2,'edit','Name Changed','b@real-domain.com'),'duplicate_email');
    assert.equal(await change(guest,2,'edit','Name Changed','typo-corrected@real-domain.com'),'changed');
    let row=(await db.query('select * from event_guest_list_entries where id=$1',[guest])).rows[0];
    assert.equal(row.id,guest);assert.equal(row.revision,3);assert.equal(row.email,'typo-corrected@real-domain.com');assert.ok(row.edited_at);
    assert.equal((await join('new@real-domain.com',request4)).outcome,'full');
    assert.equal(await change(guest,3,'cancel',null,null,false),'invalid');
    assert.equal(await change(guest,3,'cancel',null,null,true),'cancelled');
    assert.deepEqual(await join('typo-corrected@real-domain.com',request),{outcome:'unconfirmed',confirmation_code:null});
    assert.equal((await join('new@real-domain.com',request4)).outcome,'confirmed');
    row=(await db.query('select * from event_guest_list_entries where id=$1',[guest])).rows[0];
    assert.equal(row.id,guest);assert.equal(row.revision,4);assert.equal(row.cancelled_by,user);assert.ok(row.cancelled_at);
    assert.equal((await db.query('select count(*)::int as n from nye_rsvp_audit where guest_id=$1',[guest])).rows[0].n,3);
    await assert.rejects(db.query("delete from event_guest_list_entries where id=$1",[guest]),/permission denied/i);
    await assert.rejects(db.query("delete from nye_rsvp_audit where guest_id=$1",[guest]),/permission denied/i);
    await db.exec('reset role');
    // Table ledger blocks later name/contact rewriting; cancel is explicitly acknowledged and preserves link.
    await db.exec('set role service_role;');
    assert.equal((await db.query("select * from public.prepare_nye_table_reservation($1,0,6,$2,'confirm',true)",[guest2,user])).rows[0].outcome,'send');
    await db.query("insert into public.nye_rsvp_confirmation_receipts(receipt_key,event_id,provider_message_id) values ($1,51,'synthetic-provider-ref')",['a'.repeat(64)]);
    assert.equal(await change(guest2,1,'edit','Altered',null),'table_exists');
    assert.equal(await change(guest2,1,'cancel',null,null,true),'cancelled');
    await db.exec('reset role');
    assert.equal((await db.query('select count(*)::int as n from nye_table_reservations')).rows[0].n,1);
    assert.equal((await db.query('select count(*)::int as n from nye_rsvp_confirmation_receipts')).rows[0].n,1);
  }finally{await db.close();}
});
