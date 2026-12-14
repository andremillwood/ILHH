import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { ArrowRight, CalendarDays, MapPin, Mic2 } from "lucide-react";
import Footer from "@/react-app/components/Footer";
import HolidayAdmission from "@/react-app/components/HolidayAdmission";
import MasqueradeScene from "@/react-app/components/MasqueradeScene";
import Navigation from "@/react-app/components/Navigation";
import ShareButtons from "@/react-app/components/ShareButtons";
import { formatEventDate, isWeeklyPlaceholder, jamaicaDateKey } from "@/react-app/lib/platform";
import { christmasEve, christmasEveLineup, newYearsEve } from "@/shared/holiday-events";
import type { EventWithDJs } from "@/shared/types";

const editions = {
  christmas: {
    ...christmasEve,
    path: "/christmas-eve",
    title: "Christmas Eve",
    theme: "Christmas in Kingston",
    lead: "Christmas costumes and gear encouraged.",
    flyer: "/flyers/ilhh-christmas-eve-2026.webp",
    otherPath: "/new-years-eve",
    otherLabel: "New Year’s Eve",
  },
  nye: {
    ...newYearsEve,
    path: "/new-years-eve",
    title: "New Year’s Eve",
    theme: "Great Gatsby Masquerade",
    lead: "Dress for the masquerade. Ring in the new year with I Luv Hip Hop.",
    flyer: "/flyers/ilhh-nye-2026-lineup.webp",
    otherPath: "/christmas-eve",
    otherLabel: "Christmas Eve",
  },
} as const;

function safeFlyer(value?: string | null) {
  return typeof value === "string" && (/^\/(?!\/)/.test(value) || /^https:\/\//i.test(value)) ? value : null;
}

export default function HolidayLanding() {
  const { pathname, hash } = useLocation();
  const nye = pathname.replace(/\/$/, "") === editions.nye.path;
  const edition = nye ? editions.nye : editions.christmas;
  const [event, setEvent] = useState<EventWithDJs | null>(null);
  const activeEvent = event?.id === edition.id && event.event_date === edition.date ? event : null;
  const upcoming = edition.date >= jamaicaDateKey();
  const admissionReady = nye && Boolean(activeEvent) && upcoming;
  const lineup = activeEvent?.djs.length ? activeEvent.djs : nye ? [] : christmasEveLineup;
  const venueName = activeEvent?.venue_name || (!nye ? "Dulcé Lounge" : null);
  const venueAddress = activeEvent?.venue_address || (!nye ? "22 Barbican Road, Kingston" : null);
  const flyer = safeFlyer(activeEvent?.flyer_url) || edition.flyer;
  const otherArtwork = flyer !== edition.flyer;

  useEffect(() => {
    const prior = document.title;
    document.title = `${edition.title} | I Luv Hip Hop`;
    return () => { document.title = prior; };
  }, [edition.title]);
  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/events?id=${edition.id}`, { signal: abort.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (abort.signal.aborted) return;
        const matches = data?.id === edition.id && data?.event_date === edition.date &&
          typeof data.title === "string" && Array.isArray(data.djs) && !isWeeklyPlaceholder(data);
        setEvent(matches ? data : null);
      })
      .catch(() => { if (!abort.signal.aborted) setEvent(null); });
    return () => abort.abort();
  }, [edition.id, edition.date]);

  useEffect(() => {
    if (!/^(#admission|#guest-list|#presold)$/.test(hash)) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(hash.slice(1)) || document.getElementById("admission");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [admissionReady, hash]);

  return (
    <div className="min-h-screen bg-black text-white">
      <Navigation />
      <main className={nye ? "bg-gradient-to-b from-[#1e1609] via-black to-black" : "bg-gradient-to-b from-[#260709] via-black to-black"}>
        <div className="mx-auto max-w-6xl px-4 pb-20 pt-28 sm:px-7 lg:pt-32">
          <nav aria-label="Holiday editions" className="mb-8 flex flex-wrap gap-3 text-sm text-gray-300">
            <Link to="/events" className="underline">Events calendar</Link>
            <span aria-hidden="true">/</span>
            <Link to={edition.otherPath} className="underline">{edition.otherLabel}</Link>
          </nav>
          <div className="grid items-start gap-9 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:gap-14">
            <article>
              <p className={nye ? "text-sm uppercase tracking-[0.28em] text-amber-200" : "text-sm uppercase tracking-[0.28em] text-red-300"}>
                I Luv Hip Hop · Holiday editions
              </p>
              <h1 className="my-3 font-display text-6xl uppercase leading-none md:text-8xl">{edition.title}</h1>
              <h2 className={nye ? "font-heading text-2xl text-amber-200" : "font-heading text-2xl text-red-300"}>{edition.theme}</h2>
              <p className="mt-4 text-lg text-gray-200">{edition.lead}</p>
              <dl className="my-6 grid gap-3 sm:grid-cols-2">
                <div className="border border-white/20 bg-black/50 p-4">
                  <dt className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-gray-300"><CalendarDays size={16} aria-hidden="true" /> Date and doors</dt>
                  <dd className="font-heading"><time dateTime={edition.date}>{formatEventDate(edition.date)}</time></dd>
                  {activeEvent?.event_time && <dd className="text-gray-300">{activeEvent.event_time} (Jamaica time)</dd>}
                </div>
                <div className="border border-white/20 bg-black/50 p-4">
                  <dt className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-gray-300"><MapPin size={16} aria-hidden="true" /> Venue</dt>
                  <dd className="font-heading">{venueName || "To be announced"}</dd>
                  {venueAddress && <dd className="text-gray-300">{venueAddress}</dd>}
                </div>
              </dl>
              <div className="flex flex-wrap items-center gap-3">
                {upcoming && <Link to={`${edition.path}#admission`} className="press-button inline-flex items-center gap-2">
                  {nye ? "RSVP for NYE" : "Admission details"} <ArrowRight size={17} aria-hidden="true" />
                </Link>}
                <Link to={`/events/${edition.id}`} className="press-button-secondary">Event listing</Link>
              </div>
              <div className="mt-5">
                <ShareButtons url={edition.path} title={`I Luv Hip Hop · ${edition.title}`} description={edition.theme} />
              </div>
            </article>

            <figure className={nye ? "mx-auto w-full max-w-lg border border-amber-300/40 bg-black p-2" : "mx-auto w-full max-w-md border border-neon-red/50 bg-black p-2"}>
              <img src={flyer} alt={`I Luv Hip Hop ${edition.title} artwork`} width={nye ? 865 : 941} height={nye ? 1536 : 1672} decoding="async"
                onError={e => { if (otherArtwork && !e.currentTarget.src.endsWith(edition.flyer)) e.currentTarget.src = edition.flyer; }}
                className="h-auto max-h-[42rem] w-full object-contain" />
            </figure>
          </div>

          {nye && upcoming && (
            <section aria-labelledby="nye-art-title" className="mt-12 overflow-hidden border border-amber-300/40 bg-[#100e0b]">
              <div className="grid items-center lg:grid-cols-2">
                <div className="p-6 sm:p-9">
                  <p className="text-xs font-bold uppercase tracking-[.25em] text-amber-200">The 2026 NYE edition</p>
                  <h2 id="nye-art-title" className="mt-3 font-display text-4xl uppercase leading-none text-white sm:text-6xl">A night worth dressing for.</h2>
                  <p className="mt-4 max-w-lg leading-7 text-gray-300">
                    Great Gatsby Masquerade. Explore the look, discover official I Luv Hip Hop apparel,
                    and check admission availability before December 31.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link to={`${edition.path}#admission`} className="press-button">Admission details</Link>
                    <Link to="/merch" className="press-button-secondary border-amber-300/60">Shop official merch</Link>
                  </div>
                  <p className="mt-4 text-xs text-gray-400">Merchandise is sold separately. No admission or NYE exclusive product is included.</p>
                </div>
                <div className="bg-black p-4 sm:p-6"><MasqueradeScene finish="gold" label="Procedural golden Great Gatsby masquerade mask and Art Deco composition" /></div>
              </div>
            </section>
          )}

          <section id="admission" tabIndex={-1} aria-labelledby="admission-title" className="mt-12 scroll-mt-28 border-t border-white/20 pt-8">
            <h2 id="admission-title" className="mb-5 font-display text-4xl uppercase md:text-6xl">Admission</h2>
            {!upcoming ? <p>This edition has passed. <Link to="/events" className="underline">See upcoming events</Link>.</p>
              : nye ? admissionReady ? <HolidayAdmission key={edition.id} /> : (
                <div id="guest-list" tabIndex={-1} className="scroll-mt-28 border border-white/30 p-5">
                  <h3 className="font-heading text-xl">Reserve your spot</h3>
                  <p className="mt-2">J$2,000 per person, payable at the gate.</p>
                  <p className="mt-2 text-gray-300">Limited reservations. The RSVP list is not open.</p>
                </div>
              ) : (
                <div className="border border-white/30 p-5">
                  <p className="font-heading text-2xl">Free admission</p>
                  <p className="mt-2 text-gray-300">Space is limited. Admission is subject to venue capacity. Table bookings aren’t open online.</p>
                </div>
              )}
          </section>

          {nye && upcoming && (
            <section aria-labelledby="masquerade-style" className="mt-10 grid items-center gap-6 border-t border-amber-300/25 pt-8 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div>
                <h2 id="masquerade-style" className="font-display text-4xl uppercase">Dress for the masquerade</h2>
                <p className="mt-3 text-gray-300">Masks, evening wear and a little Gatsby glamour. Meet us at Dulcé Lounge on December 31.</p>
                <Link to="/new-years-eve#guest-list" className="press-button mt-5 inline-block">RSVP for NYE</Link>
              </div>
              <img src="/flyers/ilhh-nye-2026-masquerade.webp" alt="Gold masquerade masks and black eveningwear, the Great Gatsby New Year’s Eve artwork" width={650} height={1154} loading="lazy" decoding="async" className="mx-auto h-auto max-h-[26rem] w-full object-contain" />
            </section>
          )}

          {lineup.length > 0 && (
            <section aria-labelledby="lineup-title" className="mt-10 border-t border-white/20 pt-8">
              <h2 id="lineup-title" className="mb-4 flex items-center gap-3 font-display text-4xl uppercase"><Mic2 aria-hidden="true" /> DJ lineup</h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {lineup.map(dj => (
                  <li key={dj.id} className="border-l-2 border-neon-red bg-white/[0.04] p-4">
                    <strong className="font-heading">{dj.dj_name}</strong>
                    {dj.dj_description && <p className="text-gray-300">{dj.dj_description}</p>}
                    {dj.is_resident === 1 && <p className="text-gray-300">Resident DJ</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
