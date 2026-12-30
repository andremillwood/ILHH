import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { emailSenders } from './email.js';
import { newYearsEve } from '../../src/shared/holiday-events.js';
import { CONFIRMATION_START } from './nye-rsvp-confirmation.js';

export const CAMPAIGN = 'ilhh-nye-2026-guest-update-v1';
export const OWNER_EMAIL = 'andremillwood@gmail.com';
export const FLYER_HASH = 'c199df1dcda267d82101aba3c37f75dc19a12d862e04fde983104a3b774a6110';
export const FLYER_BYTES = 2475364;
// The owner's local original and the uploaded PNG decode to identical 1080x1350 RGBA pixels.
// Accept only these two byte-exact PNG representations. Resend rejects changed payloads for an existing idempotency key.
const FLYER_VARIANTS = new Map([[FLYER_BYTES, FLYER_HASH], [2302326, '56cb581f3a4b0ad8e5e56116923a781816cbf98459bdf0a8ab93c25752fb6023']]);
export const CAMPAIGN_START = Date.parse('2026-12-30T00:19:00Z');
export const CAMPAIGN_END = Date.parse('2026-12-30T23:00:00Z');
const MAX_RECIPIENTS = 100;
const SUBJECT = "You're on the NYE guest list! 🥂 | I Luv Hip Hop";
const LINK = 'https://ilovehiphopja.com/new-years-eve#guest-list';
const BODY = [
    'Thank you for RSVPing for our Great Gatsby Masquerade at Dulcé Lounge, 22 Barbican Road, on Thursday, December 31!',
    "We're excited to partner with Monymusk. Enjoy complimentary drinks on entry and free admission before 10 p.m. with your confirmed RSVP. Admission is J$2,000 at the gate thereafter.",
    'Coming with friends? Have them RSVP too: ' + LINK,
    'Tables are limited and must be reserved before the event. Reply to this email to arrange your table in advance.',
    '18 years or older. Drink responsibly.',
    'See you on the dance floor!\nThe I Luv Hip Hop Team',
];
export const campaignText = BODY.join('\n\n');
const campaignHtml = '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#181818;max-width:620px;margin:auto">' +
    BODY.map(p => '<p>' + p.replace(LINK, '<a href="' + LINK + '">RSVP for NYE</a>').replace('\n','<br>') + '</p>').join('') + '</div>';

export function activeCampaign(env: string | undefined, now = Date.now()) {
    // Entire sending window is shorter than Resend's documented 24-hour idempotency retention.
    return env === 'production' && now >= CAMPAIGN_START && now < CAMPAIGN_END;
}
export function validFlyer(raw: unknown) {
    if (typeof raw !== 'string' || !Array.from(FLYER_VARIANTS.keys()).some(bytes => raw.length === Math.ceil(bytes / 3) * 4) || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return false;
    const buffer = Buffer.from(raw, 'base64');
    return FLYER_VARIANTS.get(buffer.length) === createHash('sha256').update(buffer).digest('hex');
}
export function audienceFor(rows: Array<{ email: string | null }>) {
    const emails = rows.map(row => row.email?.trim().toLowerCase() || '').filter(email =>
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !/@(?:example\.(?:com|net|org)|localhost)$|\.(?:test|invalid|localhost)$/i.test(email));
    const unique = [...new Set(emails)].sort();
    return { emails: unique, excluded: rows.length - unique.length, digest: createHash('sha256').update(unique.join('\n')).digest('hex') };
}
export function recipientKey(email: string) {
    return CAMPAIGN + '/' + createHash('sha256').update(email.toLowerCase()).digest('hex');
}

async function getAudience(supabase: SupabaseClient) {
    const { data: event, error: eventError } = await supabase.from('events').select('id,event_date').eq('id', newYearsEve.id).maybeSingle();
    if (eventError || event?.event_date !== newYearsEve.date) throw new Error('Event not verified');
    const { data, count, error } = await supabase.from('event_guest_list_entries').select('email', { count: 'exact' })
        .eq('event_id', newYearsEve.id).is('cancelled_at',null).is('edited_at',null).lt('created_at', new Date(CONFIRMATION_START).toISOString()).order('email', { ascending: true }).limit(MAX_RECIPIENTS + 1);
    if (error || count == null) throw new Error('Guest count unavailable');
    if (count > MAX_RECIPIENTS) return { tooMany: true as const, total: count };
    if (!data || data.length !== count) throw new Error('Incomplete guest list');
    return { tooMany: false as const, total: count, ...audienceFor(data) };
}
type Sender = (input: { email: string; flyer: string }) => Promise<{ ok: boolean; reason?: string }>;
export async function providerSend({email,flyer}: Parameters<Sender>[0], sendFetch = fetch): ReturnType<Sender> {
    if (!process.env.RESEND_API_KEY) return { ok: false, reason: 'email_service_unavailable' };
    try {
        const response = await sendFetch('https://api.resend.com/emails', {
            method:'POST', signal:AbortSignal.timeout(9000),
            headers:{ Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type':'application/json', 'Idempotency-Key':recipientKey(email) },
            body: JSON.stringify({ from:emailSenders.events, to:[email], reply_to:OWNER_EMAIL, subject:SUBJECT,
                html:campaignHtml, text:campaignText, attachments:[{filename:'ILHH-Gatsby-Midnight.png', content:flyer}] }),
        });
        const result = await response.json().catch(() => ({}));
        if (response.ok && typeof result.id === 'string' && result.id) return { ok:true };
        // Never echo raw provider errors or recipient data into logs or responses.
        return { ok:false, reason: response.status === 429 ? 'provider_quota_or_rate_limit' : 'provider_rejected_or_unconfirmed' };
    } catch { return { ok:false, reason:'provider_unconfirmed' }; }
}

export async function campaignHandler(req: VercelRequest, res: VercelResponse, supabase: SupabaseClient, actorEmail: string | null, confirmed: boolean, sender: Sender = providerSend) {
    res.setHeader('Cache-Control','private, no-store');
    if (!confirmed || actorEmail?.toLowerCase() !== OWNER_EMAIL) return res.status(403).json({error:'Owner access required'});
    if (!activeCampaign(process.env.VERCEL_ENV)) return res.status(410).json({error:'Campaign closed'});
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({error:'Method not allowed'});
    if (req.method === 'POST' && (req.body?.campaign !== CAMPAIGN || !validFlyer(req.body?.flyer))) return res.status(400).json({error:'Exact approved flyer and campaign required'});
    try {
        const audience = await getAudience(supabase);
        if (audience.tooMany === true) return res.status(409).json({error:'Guest list exceeds the 100-recipient cap. Review before sending.', total:audience.total});
        if (req.method === 'GET') return res.status(200).json({campaign:CAMPAIGN, total:audience.total, eligible:audience.emails.length, excluded:audience.excluded, digest:audience.digest, subject:SUBJECT, body:campaignText, from:emailSenders.events, replyTo:OWNER_EMAIL});
        if (req.body?.count !== audience.emails.length || req.body?.digest !== audience.digest || req.body?.confirm !== true) {
            return res.status(409).json({error:'Guest list changed. Refresh and review the exact count before sending.'});
        }
        // One message per recipient, no address returned. Do not upgrade or retry quota failures.
        let accepted = 0;
        let stopped: string | null = null;
        for (const email of audience.emails) {
            if (!activeCampaign(process.env.VERCEL_ENV)) { stopped = 'campaign_closed'; break; }
            // Recheck the active exact address immediately before sending; an edited/cancelled guest
            // should not be emailed automatically from a previously loaded audience.
            const {data:active,error:activeError}=await supabase.from('event_guest_list_entries').select('id')
                .eq('event_id',newYearsEve.id).eq('email',email).is('cancelled_at',null).is('edited_at',null)
                .lt('created_at',new Date(CONFIRMATION_START).toISOString()).maybeSingle();
            if(activeError||!active){stopped='audience_changed';break;}
            const result = await sender({email,flyer:req.body.flyer});
            if (!result.ok) { stopped = result.reason || 'provider_unconfirmed'; break; }
            accepted++;
            await new Promise(resolve => setTimeout(resolve, 600));
        }
        return res.status(200).json({accepted, eligible:audience.emails.length, remaining:audience.emails.length-accepted, stopped});
    } catch { return res.status(503).json({error:'Confirmed guest list unavailable. Nothing further was queued.'}); }
}
