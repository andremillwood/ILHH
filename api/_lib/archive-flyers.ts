// Dated ILHH promotional art. Imported only as a fallback; operator-selected art wins.
const knownCovers: Readonly<Record<number, {date: string; url: string}>> = {
    31: { date: '2026-08-13', url: '/flyers/archive/ilhh-2026-08-13.webp' },
    32: { date: '2026-08-20', url: '/flyers/archive/ilhh-2026-08-20.webp' },
    33: { date: '2026-08-27', url: '/flyers/archive/ilhh-2026-08-27.webp' },
    34: { date: '2026-09-03', url: '/flyers/archive/ilhh-2026-09-03.webp' },
    35: { date: '2026-09-10', url: '/flyers/archive/ilhh-2026-09-10.webp' },
    36: { date: '2026-09-17', url: '/flyers/archive/ilhh-2026-09-17.webp' },
    37: { date: '2026-09-24', url: '/flyers/archive/ilhh-2026-09-24.webp' },
    39: { date: '2026-10-08', url: '/flyers/archive/ilhh-2026-10-08.webp' },
    40: { date: '2026-10-15', url: '/flyers/archive/ilhh-2026-10-15.webp' },
    41: { date: '2026-10-22', url: '/flyers/archive/ilhh-2026-10-22.webp' },
    42: { date: '2026-10-29', url: '/flyers/archive/ilhh-2026-10-29.webp' },
    43: { date: '2026-11-05', url: '/flyers/archive/ilhh-2026-11-05.webp' },
    46: { date: '2026-11-26', url: '/flyers/archive/ilhh-2026-11-26.webp' },
    47: { date: '2026-12-03', url: '/flyers/archive/ilhh-2026-12-03.webp' },
};

export function withArchivedFlyer<T extends {id: number; event_date: string; flyer_url?: string | null}>(event: T): T {
    const cover = knownCovers[event.id];
    if (!cover || cover.date !== event.event_date || event.flyer_url?.trim()) return event;
    return { ...event, flyer_url: cover.url };
}
