import type { VercelRequest,VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
const request=z.object({name:z.string().trim().min(2).max(100).refine(v=>!/[\u0000-\u001f\u007f-\u009f]/.test(v)),email:z.string().trim().email().max(254),requestKey:z.string().uuid(),partySize:z.number().int().min(1).max(6)}).strict();
const capacity=z.object({state:z.enum(['open','full','closed','waiting']),max_party_size:z.number().int().min(0).max(6)});
export async function nyePaidPriority(req:VercelRequest,res:VercelResponse,db:SupabaseClient){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET'&&req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 try{
  if(req.method==='GET'){
   const {data,error}=await db.rpc('nye_paid_priority_capacity');
   const parsed=capacity.safeParse(Array.isArray(data)&&data.length===1?data[0]:null);
   if(error||!parsed.success)throw Error('Unavailable');
   return res.status(200).json({state:parsed.data.state,maxPartySize:parsed.data.max_party_size,priceJmd:2000,priorityUntil:'2027-01-01T04:59:00Z'});
  }
  if(process.env.VERCEL_ENV!=='production')return res.status(409).json({state:'closed',error:'Paid priority reservations are unavailable.'});
  const parsed=request.safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:'Enter a name, email and group size of 1–6.'});
  const forwarded=req.headers['x-vercel-forwarded-for'];const ip=typeof forwarded==='string'&&isIP(forwarded.trim())?forwarded.trim():req.socket?.remoteAddress;
  const secret=process.env.CRON_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!ip||!isIP(ip)||!secret)throw Error('Rate limit unavailable');
  const key=createHmac('sha256',secret).update('ilhh-nye-paid-priority-rate-v1:'+ip).digest('hex');
  const rate=await db.rpc('consume_nye_paid_priority_rate',{p_key:key});
  if(rate.error||typeof rate.data!=='boolean')throw Error('Rate limit unavailable');
  if(!rate.data)return res.status(429).json({error:'Too many attempts. Please try again later.'});
  const b=parsed.data;
  const {data,error}=await db.rpc('join_nye_paid_priority',{p_name:b.name,p_email:b.email,p_request_key:b.requestKey,p_party_size:b.partySize});
  if(error||!Array.isArray(data)||data.length!==1)throw Error('Unavailable');
  const r=data[0];
  if(r.outcome==='confirmed'&&z.string().uuid().safeParse(r.confirmation_code).success&&r.confirmed_party_size===b.partySize)
   return res.status(200).json({outcome:'reserved_unpaid',confirmationCode:r.confirmation_code,partySize:r.confirmed_party_size,amountDueJmd:2000*r.confirmed_party_size,priorityUntil:'2027-01-01T04:59:00Z'});
  const errors:Record<string,string>={closed:'Paid priority reservations are closed.',waiting:'Complimentary registration is open; use that form instead.',full:'The paid priority guest allocation is full.',party_too_large:'Not enough priority places remain for the whole party.',unconfirmed:'A new reservation could not be confirmed. If you already have a reservation, use its original code.',invalid:'Check the guest details.'};
  if(errors[r.outcome])return res.status(r.outcome==='invalid'?400:409).json({state:['closed','waiting','full'].includes(r.outcome)?r.outcome:undefined,error:errors[r.outcome]});
  throw Error('Unknown result');
 }catch{return req.method==='GET'?res.status(200).json({state:'closed',maxPartySize:0,priceJmd:2000,priorityUntil:'2027-01-01T04:59:00Z'}):res.status(503).json({error:'Reservation result is uncertain. Retry the same details before creating another reservation.'});}
}
