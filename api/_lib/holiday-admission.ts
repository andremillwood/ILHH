import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { newYearsEve } from '../../src/shared/holiday-events.js';
import { enforceRateLimit } from './rate-limit.js';

const RequestSchema = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    requestKey: z.string().uuid(),
});

function safeCheckoutUrl(value: string | null | undefined) {
    if (!value) return null;
    try {
        const url = new URL(value);
        // An operator-configured HTTPS ticket provider, not a browser-supplied redirect.
        return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch {
        return null;
    }
}

export async function holidayAdmission(req: VercelRequest, res: VercelResponse, supabase: SupabaseClient) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    try {
        const { data: event, error: eventError } = await supabase.from('events')
            .select('id,event_date,title').eq('id', newYearsEve.id).maybeSingle();
        if (eventError) throw eventError;
        if (event?.event_date !== newYearsEve.date || event.title === 'ILHH Weekly') {
            return req.method === 'GET' ? res.status(200).json({ guestListState: 'closed', checkoutUrl: null })
                : res.status(409).json({ error: 'The guest list is closed.' });
        }
        if (req.method === 'GET') {
            const { data: setup, error } = await supabase
                .from('event_admission_settings').select('*').eq('event_id', newYearsEve.id).maybeSingle();
            if (error) throw error;
            let guestListState: 'closed' | 'full' | 'open' = 'closed';
            if (setup?.guest_list_enabled && Date.parse(setup.guest_list_closes_at) > Date.now()) {
                const { count, error: countError } = await supabase.from('event_guest_list_entries')
                    .select('id', { count: 'exact', head: true }).eq('event_id', newYearsEve.id);
                if (countError || count == null) throw countError || new Error('Guest count unavailable');
                guestListState = count >= setup.guest_limit ? 'full' : 'open';
            }
            return res.status(200).json({
                guestListState,
                checkoutUrl: setup?.presold_enabled && Date.parse(setup.presold_closes_at) > Date.now()
                    ? safeCheckoutUrl(setup.presold_checkout_url) : null,
            });
        }
        const details = RequestSchema.safeParse(req.body);
        if (!details.success) return res.status(400).json({ error: 'Enter your name and a valid email address.' });
        const limit = await enforceRateLimit(req, supabase, { bucket: 'nye_guest_list', limit: 6, windowSeconds: 3600 });
        if (!limit.allowed) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
        const { data, error } = await supabase.rpc('join_event_guest_list', {
            p_event_id: newYearsEve.id, p_name: details.data.name, p_email: details.data.email, p_request_key: details.data.requestKey,
        });
        if (error) throw error;
        const result = Array.isArray(data) ? data[0] : null;
        if (result?.outcome === 'closed') return res.status(409).json({ state: 'closed', error: 'The RSVP list is not open.' });
        if (result?.outcome === 'full') return res.status(409).json({ state: 'full', error: 'The RSVP list is full.' });
        if (result?.outcome === 'unconfirmed') return res.status(409).json({ error: 'A new spot could not be confirmed. If you already have a confirmation, keep the original code.' });
        if (result?.outcome !== 'confirmed' || !result.confirmation_code) throw new Error('Unexpected guest-list result');
        return res.status(200).json({ confirmationCode: result.confirmation_code });
    } catch (error) {
        console.error('Holiday admission unavailable:', error instanceof Error ? error.message : 'Request failed');
        if (req.method === 'GET') return res.status(200).json({ guestListState: 'closed', checkoutUrl: null });
        return res.status(503).json({ error: 'Guest-list sign-up is unavailable. Please try again later.' });
    }
}
