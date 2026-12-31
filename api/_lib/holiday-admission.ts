import { createHash } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { newYearsEve, MAX_NYE_PARTY_SIZE } from '../../src/shared/holiday-events.js';
import { enforceRateLimit } from './rate-limit.js';
import { emailSenders, sendBrandedEmail } from './email.js';
import { SUPERADMIN_EMAILS } from './admin-accounts.js';
import { notifyNyeGuest } from './nye-rsvp-confirmation.js';

const RequestSchema = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    requestKey: z.string().uuid(),
    partySize: z.number().int().min(1).max(MAX_NYE_PARTY_SIZE).default(1),
});

async function notifyNyeAdmins(supabase: SupabaseClient, code: string) {
    if (process.env.VERCEL_ENV !== 'production') return;
    try {
        // Resend deduplicates keys for 24h. Only recent confirmations can trigger an alert.
        const { data, error } = await supabase.from('event_guest_list_entries').select('name,created_at,party_size')
            .eq('event_id', newYearsEve.id).eq('id', code).is('cancelled_at',null).is('edited_at',null).abortSignal(AbortSignal.timeout(1800)).maybeSingle();
        if (error) throw error;
        const age = Date.now() - Date.parse(data?.created_at || '');
        if (!Number.isFinite(age) || age < -60000 || age > 30 * 60 * 1000) return;
        // Names are user input. Keep them out of headers and notification previews.
        const guestName = typeof data?.name === 'string'
            ? data.name.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').trim()
            : '';
        if (!guestName) return;
        const reservedAt = new Intl.DateTimeFormat('en-JM', {
            dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Jamaica',
        }).format(new Date(data.created_at));
        await sendBrandedEmail({
            to: SUPERADMIN_EMAILS, from: emailSenders.ops,
            subject: 'New NYE reservation | I Luv Hip Hop',
            preview: 'One new confirmed reservation for Dec 31.',
            title: 'New NYE reservation',
            intro: data.party_size > 1 ? `${data.party_size} spots were reserved for the Great Gatsby Masquerade on December 31. Free admission before 10 p.m. with confirmed RSVP; J$2,000 per person at the gate otherwise. Arrive together. No payment has been collected online.` : 'One spot was reserved for the Great Gatsby Masquerade on December 31. Free admission before 10 p.m. with confirmed RSVP; J$2,000 at the gate otherwise. No payment has been collected online.',
            sections: [{
                title: 'Reservation details',
                rows: [['Guest name', guestName], ['Reserved at (Jamaica time)', reservedAt], ...(data.party_size > 1 ? [['People', String(data.party_size)] as [string,string]] : [])],
            }],
            action: { label: 'Open website admin (RSVPs tab)', url: 'https://ilovehiphopja.com/admin' },
            idempotencyKey: `ilhh-nye-admin-rsvp/${createHash('sha256').update(code).digest('hex')}`, signal: AbortSignal.timeout(2600),
        });
    } catch {
        // An alert failure must not invalidate a confirmed reservation.
        console.warn('NYE admin alert unavailable');
    }
}

export async function holidayAdmission(req: VercelRequest, res: VercelResponse, supabase: SupabaseClient) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    try {
        const { data: event, error: eventError } = await supabase.from('events')
            .select('id,event_date').eq('id', newYearsEve.id).maybeSingle();
        if (eventError) throw eventError;
        if (event?.event_date !== newYearsEve.date) {
            return req.method === 'GET' ? res.status(200).json({ guestListState: 'closed', checkoutUrl: null })
                : res.status(409).json({ error: 'The guest list is closed.' });
        }
        if (req.method === 'GET') {
            const {data,error} = await supabase.rpc('nye_guest_capacity');
            const capacity=Array.isArray(data)?data[0]:null;
            if(error||!capacity||!['open','full','closed'].includes(capacity.guest_list_state)||!Number.isInteger(capacity.available_party_size))throw Error('Capacity unavailable');
            return res.status(200).json({guestListState:capacity.guest_list_state, maxPartySize:capacity.available_party_size, checkoutUrl:null});
        }
        const details = RequestSchema.safeParse(req.body);
        if (!details.success) return res.status(400).json({ error: 'Enter your name, a valid email address and a party size of 1–6.' });
        const limit = await enforceRateLimit(req, supabase, { bucket: 'nye_guest_list', limit: 6, windowSeconds: 3600 });
        if (!limit.allowed) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
        const { data, error } = await supabase.rpc('join_event_guest_list', {
            p_event_id: newYearsEve.id, p_name: details.data.name, p_email: details.data.email, p_request_key: details.data.requestKey, p_party_size: details.data.partySize,
        });
        if (error?.code==='23505') return res.status(409).json({error:'A new spot could not be confirmed. If you already have a reservation, keep its original code.'});
        if (error) throw error;
        const result = Array.isArray(data) ? data[0] : null;
        if (result?.outcome === 'closed') return res.status(409).json({ state: 'closed', error: 'The RSVP list is not open.' });
        if (result?.outcome === 'full') return res.status(409).json({ state: 'full', error: 'The RSVP list is full.' });
        if (result?.outcome === 'party_too_large') return res.status(409).json({error:'Not enough spots remain for your whole party. Try a smaller group.'});
        if (result?.outcome === 'invalid') return res.status(400).json({error:'Choose a party of 1–6 people.'});
        if (result?.outcome === 'unconfirmed') return res.status(409).json({ error: 'A new spot could not be confirmed. If you already have a confirmation, keep the original code.' });
        if (result?.outcome !== 'confirmed' || !result.confirmation_code || !Number.isInteger(result.confirmed_party_size)||result.confirmed_party_size<1||result.confirmed_party_size>MAX_NYE_PARTY_SIZE) throw new Error('Unexpected guest-list result');
        const [guestEmail] = await Promise.all([notifyNyeGuest(supabase, result.confirmation_code), notifyNyeAdmins(supabase, result.confirmation_code)]);
        return res.status(200).json({ confirmationCode: result.confirmation_code, partySize:result.confirmed_party_size, guestEmail });
    } catch (error) {
        console.error('Holiday admission unavailable:', error instanceof Error ? error.message : 'Request failed');
        if (req.method === 'GET') return res.status(200).json({ guestListState: 'closed', checkoutUrl: null });
        return res.status(503).json({ error: 'Guest-list sign-up is unavailable. Please try again later.' });
    }
}
