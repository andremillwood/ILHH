// Compile the API module with tsc to a private output folder; never send actual mail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activeCampaign, validFlyer, audienceFor, recipientKey, providerSend, campaignHandler, CAMPAIGN, CAMPAIGN_START, CAMPAIGN_END } from '../.tmp/email-test-build/api/_lib/nye-guest-mail.js';

const fixture=readFileSync(process.env.NYE_FLYER_PATH).toString('base64');
test('exact approved attachment bytes, rejects substitutions and bad base64',()=>{
  assert.equal(validFlyer(fixture),true);assert.equal(validFlyer(fixture.slice(0,100)),false);
  assert.equal(validFlyer('A'+fixture.slice(1)),false);
});
test('production-only window is less than 24h and closed before/after',()=>{
  assert.ok(CAMPAIGN_END-CAMPAIGN_START<24*60*60*1000);
  assert.equal(activeCampaign('preview',CAMPAIGN_START),false);
  assert.equal(activeCampaign('production',CAMPAIGN_START-1),false);
  assert.equal(activeCampaign('production',CAMPAIGN_START),true);
  assert.equal(activeCampaign('production',CAMPAIGN_END),false);
});
test('audience deduplicates, excludes malformed and reserved test emails, stable idempotency',()=>{
  const a=audienceFor([{email:'GUest@real-domain.com'},{email:'guest@real-domain.com'},{email:'test@example.test'},{email:'not-an-email'},{email:'other@real-domain.com'}]);
  assert.deepEqual(a.emails,['guest@real-domain.com','other@real-domain.com']);assert.equal(a.excluded,3);
  assert.equal(recipientKey('Guest@real-domain.com'),recipientKey('guest@real-domain.com'));
  assert.notEqual(recipientKey('guest@real-domain.com'),recipientKey('other@real-domain.com'));
});
test('provider request is individual, with correct attachment, exact reply address, no guest CC, fixed idempotency',async()=>{
  process.env.RESEND_API_KEY='synthetic';
  let calls=0;const result=await providerSend({email:'guest@real-domain.com',flyer:fixture},async (url,init)=>{
    calls++;assert.equal(url,'https://api.resend.com/emails');const data=JSON.parse(init.body);
    assert.deepEqual(data.to,['guest@real-domain.com']);assert.equal(data.cc,undefined);assert.equal(data.bcc,undefined);
    assert.equal(data.reply_to,'andremillwood@gmail.com');assert.equal(data.attachments[0].filename,'ILHH-Gatsby-Midnight.png');
    assert.equal(data.attachments[0].content,fixture);assert.match(data.text,/free admission before 10 p.m./);assert.match(data.text,/Monymusk/);
    assert.equal(init.headers['Idempotency-Key'],recipientKey('guest@real-domain.com'));
    return new Response(JSON.stringify({id:'fake-receipt'}),{status:200});
  });assert.equal(calls,1);assert.deepEqual(result,{ok:true});delete process.env.RESEND_API_KEY;
});
function mockDb(rows, {count=rows.length,eventDate='2026-12-31'}={}) {
  return {from(table){const chain={select(){return chain},eq(k,v){assert.ok(k==='id'||k==='event_id'||k==='email');if(k!=='email')assert.equal(v,51);return chain},lt(k,v){assert.equal(k,'created_at');assert.equal(v,'2026-12-30T01:14:39.000Z');return chain},is(k,v){assert.ok(k==='cancelled_at'||k==='edited_at');assert.equal(v,null);return chain},order(){return chain},maybeSingle:async()=>({data:{id:51,event_date:eventDate},error:null}),limit:async()=>({data:rows,count,error:null})};assert.ok(table==='events'||table==='event_guest_list_entries');return chain;}};
}
function response() {return {code:0,data:null,headers:{},setHeader(k,v){this.headers[k]=v},status(c){this.code=c;return this},json(o){this.data=o;return this}}}
test('campaign owner and production guards, exact audience/attachment only, quota stops further sends',async()=>{
  const oldEnv=process.env.VERCEL_ENV, oldNow=Date.now;process.env.VERCEL_ENV='production';Date.now=()=>CAMPAIGN_START+5000;
  try{
    const rows=[{email:'a@real-domain.com'},{email:'b@real-domain.com'}],db=mockDb(rows);
    const owner='andremillwood@gmail.com'; let calls=0;
    const sender=async()=>{calls++;return calls===1?{ok:true}:{ok:false,reason:'provider_quota_or_rate_limit'}};
    let res=response();await campaignHandler({method:'POST',body:{}},res,db,'other@real-domain.com',true,sender);assert.equal(res.code,403);
    res=response();await campaignHandler({method:'GET'},res,db,owner,false,sender);assert.equal(res.code,403);
    res=response();await campaignHandler({method:'GET'},res,db,owner,true,sender);assert.equal(res.data.eligible,2);assert.equal(res.data.emails,undefined);const {digest}=res.data;
    res=response();await campaignHandler({method:'POST',body:{campaign:CAMPAIGN,confirm:true,count:2,digest,flyer:'wrong'}},res,db,owner,true,sender);assert.equal(res.code,400);
    res=response();await campaignHandler({method:'POST',body:{campaign:CAMPAIGN,confirm:true,count:1,digest,flyer:fixture}},res,db,owner,true,sender);assert.equal(res.code,409);
    assert.equal(calls,0);
    res=response();await campaignHandler({method:'POST',body:{campaign:CAMPAIGN,confirm:true,count:2,digest,flyer:fixture}},res,db,owner,true,sender);assert.deepEqual(res.data,{accepted:1,eligible:2,remaining:1,stopped:'provider_quota_or_rate_limit'});assert.equal(calls,2);
    res=response();await campaignHandler({method:'GET'},res,mockDb(rows,{count:101}),owner,true,sender);assert.equal(res.code,409);
    res=response();await campaignHandler({method:'GET'},res,mockDb(rows,{eventDate:'2026-12-30'}),owner,true,sender);assert.equal(res.code,503);
  }finally{Date.now=oldNow;if(oldEnv===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=oldEnv}
});
