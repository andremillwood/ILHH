import { useEffect, useState } from "react";
import { Camera, Download, Instagram, ExternalLink, X } from "lucide-react";
import Navigation from "@/react-app/components/Navigation";
import Footer from "@/react-app/components/Footer";

interface Gallery {
  id: number;
  title: string | null;
  partner_name: string;
  partner_logo_url: string | null;
  partner_instagram: string | null;
  gallery_url: string | null;
  description: string | null;
  featured_image_url: string | null;
  is_featured: number;
  source_label?: string | null;
  allow_download?: boolean | null;
  events?: { title?: string; event_date?: string; venue_name?: string } | null;
  event_gallery_images?: Array<{
    id: number;
    image_url: string;
    thumbnail_url: string | null;
    caption: string | null;
    photographer_name: string | null;
    downloadable: boolean | null;
  }>;
}

export default function Gallery() {
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(12);
  const [errorMessage, setErrorMessage] = useState("");
  const [selectedImage, setSelectedImage] = useState<{ url: string; partner: string; downloadable: boolean } | null>(null);

  useEffect(() => {
    fetch("/api/galleries")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Failed to load galleries");
        return data;
      })
      .then((data) => {
        setGalleries(Array.isArray(data) ? data : []);
        setErrorMessage("");
        setLoading(false);
      })
      .catch((err) => {
        console.error(err);
        setGalleries([]);
        setErrorMessage("Gallery images are being refreshed. Please check back shortly.");
        setLoading(false);
      });
  }, []);

  const visibleGalleries = galleries.filter(gallery =>
    [gallery.title, gallery.partner_name, gallery.description, gallery.events?.title]
      .some(value => value?.toLowerCase().includes(search.trim().toLowerCase()))
  );

  return (
    <div className="min-h-screen bg-black graffiti-texture">
      <Navigation />

      <div className="pt-32 pb-20 px-4">
        <div className="max-w-7xl mx-auto">
          <div className="mb-16 border-b-8 border-neon-red pb-8">
            <span className="press-label mb-5">Kingston contact sheets</span>
            <h1 className="font-display text-7xl uppercase leading-[0.88] text-white md:text-9xl">
              SEEN IN THE DANCE
            </h1>
            <p className="mt-6 max-w-3xl font-body text-lg leading-8 text-gray-300">
              Documentary frames from the room: selectors, dancers, crews and the people carrying Kingston nightlife.
            </p>
            <a href="https://skkanme.picflow.com/" target="_blank" rel="noopener noreferrer" className="press-button-secondary mt-5 inline-flex">
              <ExternalLink className="mr-2 h-4 w-4" /> Visit Skkan Media Entertainment
            </a>
          </div>

          {!loading && !errorMessage && galleries.length > 0 && (
            <label className="mb-6 block max-w-md text-sm text-white">
              Find a gallery by title, date or partner
              <input type="search" value={search} onChange={e => { setSearch(e.target.value); setVisibleLimit(12); }}
                placeholder="Try Nov 12 or Skkan"
                className="mt-2 block w-full border border-white/30 bg-black px-3 py-2 text-white" />
            </label>
          )}
          {loading ? (
            <div className="text-center text-white font-heading text-xl">
              Loading galleries...
            </div>
          ) : errorMessage ? (
            <div className="text-center">
              <div className="neon-border bg-black/80 backdrop-blur-md p-12 inline-block">
                <p className="text-gray-400 font-heading text-lg">
                  {errorMessage}
                </p>
              </div>
            </div>
          ) : visibleGalleries.length === 0 ? (
            <div className="text-center">
              <div className="neon-border bg-black/80 backdrop-blur-md p-12 inline-block">
                <p className="text-gray-400 font-heading text-lg mb-4">
                  {search ? "No albums match that search" : "Photo galleries coming soon"}
                </p>
                <p className="text-gray-500 text-sm font-heading">
                  {search ? "Try a different title, date or partner." : "Check back after the next event for fresh shots"}
                </p>
              </div>
            </div>
          ) : (
            <>
            <div className="grid gap-10 md:grid-cols-2">
              {visibleGalleries.slice(0, visibleLimit).map((gallery) => (
                <div
                  key={gallery.id}
                  className="group overflow-hidden border-t border-white/30 bg-black pt-4 transition"
                >
                  {gallery.featured_image_url ? (
                    <button type="button" className="relative block w-full aspect-[4/3] cursor-pointer overflow-hidden bg-black"
                      aria-label={`View cover image for ${gallery.title || gallery.partner_name}`}
                      onClick={() => gallery.featured_image_url && setSelectedImage({
                        url: gallery.featured_image_url, partner: gallery.partner_name, downloadable: gallery.allow_download !== false
                      })}>
                      <img src={gallery.featured_image_url} alt="" loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                    </button>
                  ) : <Camera aria-hidden="true" className="h-8 w-8 text-neon-red" />}

                  <div className="px-1 py-5">
                    <div className="flex items-center justify-between mb-3">
                                <h3 className="font-display text-3xl uppercase text-white">
                        {gallery.title || gallery.partner_name}
                      </h3>
                      {gallery.partner_instagram && (
                        <a
                          href={`https://instagram.com/${gallery.partner_instagram}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-neon-red hover:text-white transition"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Instagram className="w-5 h-5" />
                        </a>
                      )}
                    </div>

                    <p className="mb-2 text-sm text-gray-300">Photos by {gallery.partner_name}</p>
                    {gallery.description && (
                      <p className="text-gray-400 text-sm font-heading mb-4">
                        {gallery.description}
                      </p>
                    )}
                    {gallery.events?.title && (
                      <p className="text-neon-red text-xs font-heading uppercase mb-4">
                        {gallery.events.title} {gallery.events.event_date ? `/ ${new Date(gallery.events.event_date).toLocaleDateString()}` : ""}
                      </p>
                    )}

                    {gallery.event_gallery_images && gallery.event_gallery_images.length > 0 && (
                      <div className="grid grid-cols-3 gap-2 mb-4">
                        {gallery.event_gallery_images.slice(0, 6).map((image) => (
                          <button
                            key={image.id}
                            type="button"
                            onClick={() => setSelectedImage({ url: image.image_url, partner: image.caption || gallery.title || gallery.partner_name, downloadable: gallery.allow_download !== false && image.downloadable !== false })}
                            className="aspect-square bg-black overflow-hidden border border-white/10 hover:border-neon-red"
                          >
                            <img src={image.thumbnail_url || image.image_url} alt={image.caption || gallery.partner_name} className="w-full h-full object-cover" />
                          </button>
                        ))}
                      </div>
                    )}

                    {gallery.gallery_url && (
                      <a
                        href={gallery.gallery_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="press-button-secondary w-full"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ExternalLink className="w-4 h-4 mr-2" />
                        View Full Gallery <span className="sr-only">: {gallery.title || gallery.partner_name}</span>
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {visibleGalleries.length > visibleLimit && (
              <button type="button" className="press-button-secondary mt-8" onClick={() => setVisibleLimit(limit => limit + 12)}>
                Show more galleries
              </button>
            )}
            </>
          )}
        </div>
      </div>

      {/* Lightbox Modal */}
      {selectedImage && (
        <div 
          className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4"
          onClick={() => setSelectedImage(null)}
        >
          <button
            className="absolute top-8 right-8 text-white hover:text-neon-red transition"
            onClick={() => setSelectedImage(null)}
          >
            <X className="w-10 h-10" />
          </button>
          <div className="max-w-6xl w-full">
            <img
              src={selectedImage.url}
              alt={selectedImage.partner}
              className="w-full h-auto max-h-[80vh] object-contain"
            />
            <p className="text-white font-heading text-center mt-4 text-xl">
              {selectedImage.partner}
            </p>
            {selectedImage.downloadable && <a href={selectedImage.url} download className="mx-auto mt-4 flex w-fit items-center gap-2 px-5 py-3 neon-border bg-neon-red text-black hover:bg-black hover:text-neon-red transition font-heading uppercase">
              <Download className="w-4 h-4" /> Download Image
            </a>}
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
