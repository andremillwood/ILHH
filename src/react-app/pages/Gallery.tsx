import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Camera, ExternalLink, Search, X } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router";
import Navigation from "@/react-app/components/Navigation";
import Footer from "@/react-app/components/Footer";
import {
  type Album, type GalleryRecord, galleryDateLabel, galleryMonths, ilhhRecapIndex, isIlhhRecap, matchesAlbum, prepareAlbums,
} from "@/react-app/lib/galleryArchive";

const pageSize = 12;
const inputStyle = "min-h-12 w-full rounded-sm border border-white/30 bg-black px-3 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-neon-red";

function AlbumCover({ album, eager = false }: { album: Album; eager?: boolean }) {
  const [failedSource, setFailedSource] = useState("");
  if (album.cover && failedSource !== album.cover) {
    return (
      <figure>
        <img src={album.cover} alt={album.coverCaption || `Cover of ${album.title}`} loading={eager ? "eager" : "lazy"}
          onError={() => setFailedSource(album.cover)} className="aspect-[16/9] w-full object-cover" />
        {album.coverCredit && <figcaption className="bg-black px-4 py-2 text-xs text-gray-300">Cover photo: {album.coverCredit}</figcaption>}
      </figure>
    );
  }
  const partnerLabel = isIlhhRecap(album.href) ? "I Luv Hip Hop on Picflow" : album.href ? "Photos hosted off-site" : "No cover available";
  return (
    <div className="relative flex min-h-32 flex-col justify-between gap-5 overflow-hidden bg-[#171311] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <Camera aria-hidden="true" className="h-5 w-5 text-neon-red" />
        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-gray-300">{partnerLabel}</span>
      </div>
      <p className="font-display text-3xl uppercase leading-none text-white" aria-hidden="true">
        {album.date ? galleryDateLabel(album.date) : "Photo album"}
      </p>
    </div>
  );
}

function PartnerLink({ album }: { album: Album }) {
  if (!album.href) return null;
  return (
    <a href={album.href} target="_blank" rel="noopener noreferrer"
      className="press-button-secondary inline-flex min-h-11 items-center gap-2">
      Open full album <ExternalLink aria-hidden="true" className="h-4 w-4" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function AlbumDetail({ album, backTo }: { album: Album; backTo: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<Album["images"][number] | null>(null);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  useEffect(() => {
    if (selected && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [selected]);
  const previews = album.images.filter(image => !failedImages.includes(image.thumbnail));
  return (
    <article>
      <Link to={backTo} className="mb-8 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-white hover:text-neon-red">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back to gallery archive
      </Link>
      <div className="grid gap-6 border-b border-white/20 pb-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="self-center">
          <p className="mb-3 text-sm font-semibold text-neon-red">
            {galleryDateLabel(album.date)}{album.events?.venue_name ? ` · ${album.events.venue_name}` : ""}
          </p>
          <h1 className="break-words font-display text-5xl uppercase leading-none text-white md:text-7xl">{album.title}</h1>
          <p className="mt-4 text-sm text-gray-200">{isIlhhRecap(album.href) ? "Album hosted by I Luv Hip Hop" : `Photos by ${album.partner_name}`}</p>
          {album.description && <p className="mt-2 text-sm text-gray-400">{album.description}</p>}
          {album.href && <div className="mt-5"><PartnerLink album={album} /></div>}
        </div>
        <div className="overflow-hidden border border-white/20"><AlbumCover album={album} eager /></div>
      </div>
      <section className="mt-8" aria-labelledby="gallery-preview-heading">
        <h2 id="gallery-preview-heading" className="font-display text-3xl uppercase text-white">
          {previews.length ? "Album previews" : "Where to see the photos"}
        </h2>
        {previews.length ? (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {previews.map((image, index) => (
              <button type="button" key={image.id} aria-label={image.caption || `View photo ${index + 1}`}
                onClick={() => setSelected(image)} className="overflow-hidden border border-white/20 bg-black text-left hover:border-neon-red">
                <img src={image.thumbnail} alt={image.caption || ""} loading="lazy" className="aspect-square w-full object-cover"
                  onError={() => setFailedImages(current => [...current, image.thumbnail])} />
              </button>
            ))}
          </div>
        ) : (
          <p className="mt-2 max-w-xl text-gray-300">
            {album.href ? "No photos are shown on this page. Open the full album to see them on the photographer’s site."
              : "No preview or external album link is currently available for this entry."}
          </p>
        )}
      </section>
      <dialog ref={dialog} onClose={() => setSelected(null)} aria-label="Photo preview"
        className="m-auto w-[min(92vw,64rem)] max-w-none border border-white/30 bg-black p-4 text-white backdrop:bg-black/90">
        {selected && (
          <div>
            <form method="dialog" className="mb-2 flex justify-end">
              <button type="submit" className="flex min-h-11 items-center gap-2 px-3 text-sm font-semibold hover:text-neon-red">
                <X aria-hidden="true" className="h-5 w-5" /> Close photo
              </button>
            </form>
            <img src={selected.src} alt={selected.caption || `Photo from ${album.title}`}
              className="max-h-[75vh] w-full object-contain" />
            {(selected.caption || selected.photographer_name) && (
              <p className="mt-3 text-center text-sm text-gray-300">
                {[selected.caption, selected.photographer_name].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
        )}
      </dialog>
    </article>
  );
}

export default function Gallery() {
  const { albumSlug } = useParams<{ albumSlug: string }>();
  const [params, setParams] = useSearchParams();
  const [galleries, setGalleries] = useState<GalleryRecord[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(pageSize);
  const query = params.get("q") || "";
  const year = params.get("year") || "";
  const month = params.get("month") || "";
  const oldest = params.get("sort") === "oldest";
  const filtered = Boolean(query || year || month);
  const backTo = `/gallery${params.size ? `?${params.toString()}` : ""}`;
  const detailLink = (album: Album) => `/gallery/${album.slug}${params.size ? `?${params.toString()}` : ""}`;

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/galleries", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Unable to load archive");
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("Unexpected archive response");
        if (!controller.signal.aborted) setGalleries(data);
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [retry]);

  const albums = useMemo(() => prepareAlbums(galleries || []), [galleries]);
  const selected = albums.find(album => album.slug === albumSlug);
  const latest = albums.find(album => album.date);
  const years = [...new Set(albums.map(album => album.date.slice(0, 4)).filter(Boolean))];
  const results = albums
    .filter(album => (!year || album.date.slice(0, 4) === year) && (!month || album.date.slice(5, 7) === month) && matchesAlbum(album, query))
    .sort((a, b) => !a.date || !b.date ? Number(!a.date) - Number(!b.date) : oldest ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date));

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setVisibleLimit(pageSize);
    setParams(next, { replace: true });
  }

  return (
    <div className="min-h-screen bg-black graffiti-texture">
      <Navigation />
      <main className="mx-auto max-w-7xl px-4 pb-20 pt-28 sm:px-8 sm:pt-32">
        {albumSlug && selected ? <AlbumDetail key={selected.slug} album={selected} backTo={backTo} /> : (
          <>
            {!albumSlug && (
              <header className="mb-8 border-b-4 border-neon-red pb-6">
                <span className="press-label mb-4">Kingston nightlife archive</span>
                <h1 className="font-display text-5xl uppercase leading-[0.96] text-white sm:text-7xl xl:text-9xl">Seen in the dance</h1>
                <p className="mt-3 max-w-2xl text-base leading-relaxed text-gray-300">
                  Find the night you were there. New recaps are on I Luv Hip Hop’s Picflow. Older SkkanMe albums remain in the archive.
                </p>
                <a href={ilhhRecapIndex} target="_blank" rel="noopener noreferrer" className="press-button-secondary mt-4 inline-flex items-center gap-2">
                  Open I Luv Hip Hop on Picflow <ExternalLink aria-hidden="true" className="h-4 w-4" />
                </a>
              </header>
            )}
            {error ? (
              <div className="border border-white/20 bg-black p-6 text-white" role="alert">
                <p>The gallery archive didn’t load.</p>
                <button className="press-button-secondary mt-3" type="button"
                  onClick={() => { setError(false); setRetry(n => n + 1); }}>Try again</button>
              </div>
            ) : galleries === null ? <p role="status" className="text-gray-300">Loading albums…</p>
              : albumSlug ? (
                <section className="border border-white/20 bg-black p-6 text-white">
                  <h1 className="font-display text-4xl uppercase">Album not found</h1>
                  <p className="my-3 text-gray-300">This album isn’t in the current archive.</p>
                  <Link to={backTo} className="press-button-secondary inline-flex">Browse all albums</Link>
                </section>
              ) : albums.length === 0 ? <p className="text-gray-300">There are no albums in the archive yet.</p> : (
                <>
                  {latest && !filtered && !oldest && (
                    <Link to={detailLink(latest)} className="mb-6 flex min-h-14 items-center justify-between gap-4 border border-neon-red bg-black p-4 text-white transition hover:bg-white/10">
                      <span><span className="mr-3 text-xs font-bold uppercase tracking-[0.12em] text-neon-red">Latest album</span>
                        <span className="block font-semibold sm:inline">{galleryDateLabel(latest.date)}</span></span>
                      <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
                    </Link>
                  )}
                  <section aria-label="Gallery filters" className="grid grid-cols-2 gap-3 border border-white/20 bg-black p-4 md:grid-cols-[2fr_1fr_1fr_1fr]">
                    <label className="col-span-2 text-sm font-semibold text-white md:col-span-1">
                      Search albums
                      <div className="relative mt-1">
                        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-4 h-4 w-4 text-gray-400" />
                        <input className={`${inputStyle} pl-9`} type="search" value={query}
                          placeholder="Try Nov 12 or Skkan" onChange={e => setFilter("q", e.target.value)} />
                      </div>
                    </label>
                    <label className="text-sm font-semibold text-white">Year
                      <select className={`${inputStyle} mt-1`} value={year} onChange={e => setFilter("year", e.target.value)}>
                        <option value="">All years</option>{years.map(item => <option key={item}>{item}</option>)}
                      </select>
                    </label>
                    <label className="text-sm font-semibold text-white">Month
                      <select className={`${inputStyle} mt-1`} value={month} onChange={e => setFilter("month", e.target.value)}>
                        <option value="">All months</option>
                        {galleryMonths.map((name, index) => <option key={name} value={String(index + 1).padStart(2, "0")}>{name}</option>)}
                      </select>
                    </label>
                    <label className="col-span-2 text-sm font-semibold text-white md:col-span-1">Order
                      <select className={`${inputStyle} mt-1`} value={oldest ? "oldest" : ""} onChange={e => setFilter("sort", e.target.value)}>
                        <option value="">Newest first</option><option value="oldest">Oldest first</option>
                      </select>
                    </label>
                  </section>
                  <div className="mt-4 flex min-h-11 items-center justify-between gap-4">
                    <p role="status" className="text-sm text-gray-300">{results.length} {results.length === 1 ? "album" : "albums"}</p>
                    {(filtered || oldest) && <button type="button" onClick={() => { setParams({}, { replace: true }); setVisibleLimit(pageSize); }}
                      className="min-h-11 text-sm font-semibold text-white underline hover:text-neon-red">Reset filters</button>}
                  </div>
                  {!results.length ? <p className="mt-2 bg-black py-5 text-gray-300">No albums match. Try another month or search.</p> : (
                    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {results.slice(0, visibleLimit).map(album => (
                        <li key={album.slug} className="border border-white/20 bg-black transition hover:border-neon-red">
                          <Link to={detailLink(album)} className="block h-full">
                            <AlbumCover album={album} />
                            <div className="p-4">
                              <p className="text-xs font-semibold text-neon-red">{galleryDateLabel(album.date)}</p>
                              <h2 className="mt-1 break-words font-display text-2xl uppercase leading-tight text-white">{album.title}</h2>
                              <p className="mt-2 flex items-center justify-between gap-2 text-sm text-gray-300">
                                {album.partner_name}<ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-white" />
                              </p>
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {results.length > visibleLimit && <button type="button" className="press-button-secondary mt-7"
                    onClick={() => setVisibleLimit(current => current + pageSize)}>Show more albums</button>}
                </>
              )}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
