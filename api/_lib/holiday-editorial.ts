import { christmasEve, christmasEveLineup, december10, december17, newYearsEve } from '../../src/shared/holiday-events.js';

type EventRow = { id: number; event_date: string; title: string };
const edits = {
    [december10.id]: {
        date: december10.date, title: 'I Luv Hip Hop Thursdays with DJ 3D', theme: 'Christmas season',
        sub_theme: null, description: 'DJ 3D at Dulcé Lounge. No cover charge. J$500 mixed-drink special for this edition.',
        event_time: '9:00 PM', venue_name: 'Dulcé Lounge', venue_address: '22 Barbican Road, Kingston',
        flyer_url: '/flyers/ilhh-dec10-2026.webp', is_featured: true, is_special: false,
        djs: [{ id: -4801, dj_name: 'DJ 3D', dj_description: null, is_resident: 0 }],
    },
    [christmasEve.id]: {
        date: christmasEve.date, title: 'I Luv Hip Hop Christmas Eve', theme: 'Christmas Eve',
        sub_theme: 'Christmas costumes and gear encouraged',
        description: 'Christmas Eve with Blaxxtar as Santa Claus and DJ Andre Millwood. Free admission.',
        event_time: null, venue_name: 'Dulcé Lounge', venue_address: '22 Barbican Road, Kingston',
        flyer_url: '/flyers/ilhh-christmas-eve-2026.webp', is_featured: true, is_special: true, djs: christmasEveLineup,
    },
    [newYearsEve.id]: {
        date: newYearsEve.date, title: 'I Luv Hip Hop New Year’s Eve', theme: 'Great Gatsby Masquerade',
        sub_theme: 'Great Gatsby Masquerade',
        description: 'Ring in the new year at the Great Gatsby Masquerade with headliner Supa Hype and resident DJ Steamaz.',
        event_time: null, venue_name: 'Dulcé Lounge', venue_address: '22 Barbican Road, Kingston',
        flyer_url: '/flyers/ilhh-nye-2026-lineup.webp', is_featured: true, is_special: true,
        djs: [
            { id: -5101, dj_name: 'Supa Hype', dj_description: 'Headliner', is_resident: 0 },
            { id: -5102, dj_name: 'Steamaz', dj_description: null, is_resident: 1 },
        ],
    },
} as const;

export function withHolidayEditorial<T extends EventRow & { djs?: ReadonlyArray<{ dj_name: string }> }>(event: T) {
    if (event.id === december17.id && event.event_date === december17.date && event.title === 'ILHH Weekly') {
        return {
            ...event,
            title: 'I Luv Hip Hop Thursdays with Troy Finzi',
            description: 'Troy Finzi is the featured DJ at Dulcé Lounge. No cover charge. The flyer lists a J$500 mixed drink and 2-for-1 rum specials for this edition.',
            sub_theme: null,
            flyer_url: '/flyers/ilhh-dec17-2026.webp',
            djs: [
                { id: -4901, dj_name: 'Troy Finzi', dj_description: 'Featured DJ', is_resident: 0, photo_url: '/djs/troy-finzi-dec17-2026.webp' },
                ...(event.djs ?? []).filter(({ dj_name }) => !/^(?:dj\s+)?troy\s+finzi$/i.test(dj_name.trim())),
            ],
        };
    }
    const edit = edits[event.id as keyof typeof edits];
    if (!edit || edit.date !== event.event_date || event.title !== 'ILHH Weekly') return event;
    const { date: _date, ...fields } = edit;
    return { ...event, ...fields };
}
