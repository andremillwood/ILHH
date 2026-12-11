import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, Clock3, MapPin } from 'lucide-react';
import Navigation from '@/react-app/components/Navigation';
import Footer from '@/react-app/components/Footer';
import ShareButtons from '@/react-app/components/ShareButtons';
import type { EventWithDJs } from '@/shared/types';
import { currentOrNextThursday, findThursdayEdition, configuredThursdayLinks } from '@/shared/thursday';
import { isNewYearsEve, isHolidayEvent } from '@/shared/holiday-events';
import { formatEventDate } from '@/react-app/lib/platform';

export default function ThisThursday() {
  const [now, setNow] = useState(() => new Date());
  const date = currentOrNextThursday(now);
  const [listing, setListing] = useState<{ date: string; event: EventWithDJs | null } | null>(null);
  useEffect(() => {
    const prior = document.title;
    document.title = 'This Thursday | I Luv Hip Hop';
    return () => { document.title = prior; };
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    fetch('/api/events')
      .then(response => response.ok ? response.json() : [])
      .then(rows => {
        if (active) setListing({ date, event: Array.isArray(rows) ? findThursdayEdition(rows as EventWithDJs[], date) : null });
      }).catch(() => { if (active) setListing({ date, event: null }); });
    return () => { active = false; };
  }, [date]);
  const event = listing?.date === date ? listing.event : null;
  const holidayUrl = event && isHolidayEvent(event) ? isNewYearsEve(event) ? '/new-years-eve' : '/christmas-eve' : null;
  const links = event && !holidayUrl ? configuredThursdayLinks(import.meta.env.VITE_ILHH_THURSDAY_ACTIONS, event, now) : null;
  const loading = listing?.date !== date;
  return (
    <div className="min-h-screen bg-black text-white">
      <Navigation />
      <main className="mx-auto max-w-6xl px-4 pb-20 pt-28 sm:px-8">
        <div className="border-b border-neon-red/60 pb-5">
          <p className="font-heading text-xs font-bold uppercase tracking-[.27em] text-neon-red">I Luv Hip Hop · Kingston</p>
          <h1 className="mt-3 font-display text-5xl uppercase sm:text-7xl">This Thursday</h1>
          <p className="mt-2 flex items-center gap-2 font-heading text-gray-100"><CalendarDays size={18} aria-hidden="true" />{formatEventDate(date)}</p>
          <ShareButtons url="/this-thursday" title="This Thursday | I Luv Hip Hop" className="mt-4" />
        </div>
        <div className="mt-7 grid gap-7 md:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
          {event?.flyer_url && <img className="order-2 mx-auto w-full max-w-md rounded md:order-1 border border-white/10 object-contain" src={event.flyer_url} alt={`${event.title} event flyer`} />}
          <div className={event?.flyer_url ? 'order-1 md:order-2' : 'md:col-span-2'}>
            <h2 className="font-display text-4xl uppercase">{event?.title || (loading ? 'Checking the programme…' : 'This week’s details aren’t confirmed yet')}</h2>
            {event ? (
              <>
                {event.description && <p className="mt-3 max-w-prose text-gray-200">{event.description}</p>}
                <div className="mt-5 space-y-2 text-sm text-gray-300">
                  <p className="flex items-center gap-2"><MapPin aria-hidden="true" size={16} />{[event.venue_name, event.venue_address].filter(Boolean).join(' · ') || 'Venue to be announced'}</p>
                  <p className="flex items-center gap-2"><Clock3 aria-hidden="true" size={16} />{event.event_time || 'Doors to be announced'}</p>
                </div>
                {event.djs?.length > 0 && <p className="mt-4 text-gray-200">Lineup: {event.djs.map(dj => dj.dj_name).join(' · ')}</p>}
                {event.djs?.filter(dj => dj.photo_url).map(dj => (
                  <figure key={dj.id} className="mt-4 w-36 overflow-hidden rounded border border-white/25">
                    <img src={dj.photo_url ?? undefined} alt={`${dj.dj_name}, DJ`} width={640} height={700} loading="lazy" className="block h-auto w-full" />
                  </figure>
                ))}
                {holidayUrl ? <Link className="press-button mt-6 inline-flex" to={holidayUrl}>See holiday admission</Link> : (
                  <div className="mt-6 grid gap-3 sm:grid-cols-2" aria-label="Thursday RSVP and tables">
                    <div className="border border-white/25 p-4"><h3 className="font-heading text-xl">RSVP</h3>
                      {links?.rsvpUrl ? <a className="press-button mt-3 inline-flex" href={links.rsvpUrl}>RSVP to attend</a>
                        : <p className="mt-2 text-sm text-gray-300">RSVP isn’t open for this edition.</p>}
                    </div>
                    <div className="border border-white/25 p-4"><h3 className="font-heading text-xl">Tables</h3>
                      {links?.tableUrl ? <a className="press-button-secondary mt-3 inline-flex" href={links.tableUrl}>Request a table</a>
                        : <p className="mt-2 text-sm text-gray-300">Table requests aren’t open for this edition.</p>}
                    </div>
                  </div>
                )}
                <Link className="mt-5 inline-flex text-sm text-gray-200 underline" to={`/events/${event.id}`}>View full event details</Link>
              </>
            ) : !loading ? (
              <div className="mt-4 space-y-4 text-gray-200">
                <p>No RSVP or table requests are open. This page will show the next confirmed Thursday edition when it’s announced.</p>
                <Link className="press-button-secondary inline-flex" to="/events">See the event calendar</Link>
              </div>
            ) : null}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
