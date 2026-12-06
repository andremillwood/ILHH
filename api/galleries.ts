import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicArchive, verifiedMatches } from './_lib/skkan-archive.js';


const baseGallerySelect = '*, events(id, title, event_date, venue_name)';
const gallerySelectWithImages = `${baseGallerySelect}, event_gallery_images(*)`;

async function fetchGalleries(supabase: any, includeImages = true) {
    let query = supabase
        .from('galleries')
        .select(includeImages ? gallerySelectWithImages : baseGallerySelect)
        .or('status.is.null,status.eq.published')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });


    return query;
}


export default async function handler(req: VercelRequest, res: VercelResponse) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
        const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
        const { createClient } = await import('@supabase/supabase-js');
        const supabase = createClient(supabaseUrl!, supabaseAnonKey!);

        const eventId = req.query.event_id ? Number(req.query.event_id) : undefined;
        if (eventId !== undefined && (!Number.isSafeInteger(eventId) || eventId < 1)) return res.status(400).json({ error: 'Invalid event ID' });
        let { data: galleries, error } = await fetchGalleries(supabase);

        if (error && /event_gallery_images|relationship|schema cache/i.test(error.message || '')) {
            console.warn('Gallery image relationship unavailable, falling back to gallery records:', error.message);
            const fallback = await fetchGalleries(supabase, false);
            galleries = fallback.data?.map((gallery: any) => ({ ...gallery, event_gallery_images: [] })) || [];
            error = fallback.error;
        }

        if (error) {
            console.error('Error fetching galleries:', error);
            return res.status(500).json({ error: error.message });
        }

        // Confirm dates and unique matches against live public events. An unavailable
        // event lookup does not prevent browsing the partner links.
        const matches = await supabase.from('events').select('id,event_date,title,venue_name')
            .in('event_date', verifiedMatches.map(([, date]) => date));
        return res.status(200).json(publicArchive(error ? [] : galleries || [], matches.data || [], eventId));
    } catch (error: any) {
        console.error('Error in galleries handler:', error);
        return res.status(500).json({ error: error.message });
    }
}
