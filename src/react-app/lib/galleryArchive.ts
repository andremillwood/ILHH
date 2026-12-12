import { getApprovedGalleryMedia } from "./approvedGalleryMedia";

export interface GalleryImage {
  id: number;
  image_url: string;
  thumbnail_url: string | null;
  caption: string | null;
  photographer_name: string | null;
}

export interface GalleryRecord {
  id: number;
  title: string | null;
  partner_name: string;
  partner_instagram: string | null;
  gallery_url: string | null;
  description: string | null;
  featured_image_url: string | null;
  status?: string | null;
  source_label?: string | null;
  events?: { title?: string; event_date?: string; venue_name?: string } | null;
  event_gallery_images?: GalleryImage[];
}

const months = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function validDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10) : "";
}

export function galleryDate(gallery: GalleryRecord) {
  const eventDate = gallery.events?.event_date?.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if (eventDate) {
    const date = validDate(Number(eventDate[1]), Number(eventDate[2]), Number(eventDate[3]));
    if (date) return date;
  }
  const titleDate = gallery.title?.match(/\b([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})\b/i);
  if (!titleDate) return "";
  const month = months.findIndex(name => titleDate[1].length >= 3 && name.toLowerCase().startsWith(titleDate[1].toLowerCase())) + 1;
  return month ? validDate(Number(titleDate[3]), month, Number(titleDate[2])) : "";
}

export function galleryDateLabel(date: string) {
  if (!date) return "Date not listed";
  return new Intl.DateTimeFormat("en-JM", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    .format(new Date(date + "T00:00:00Z"));
}

export function publicUrl(value: string | null | undefined) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function isPicflowHost(host: string) {
  return /(?:^|\.)(?:picflow\.com|picflow\.app|picflow\.io)$/i.test(host);
}

export const ilhhRecapIndex = 'https://iluvhiphop.picflow.com/';
export function isIlhhRecap(value: string | null | undefined) {
  const href = publicUrl(value);
  return Boolean(href && new URL(href).hostname === 'iluvhiphop.picflow.com');
}

/** Existing published image fields are the only image source. Partner albums on
 * Picflow are link-only: never derive, request or display their media here. */
export function publishedImageUrl(gallery: GalleryRecord, candidate: string | null | undefined) {
  if (!candidate || (gallery.status && gallery.status !== "published")) return "";
  // Same-site, explicitly selected images, never a network-relative URL or a proxy path.
  if (/^\/(?!\/)[a-z\d/_-]+(?:\.[a-z\d_-]+)*\.(?:png|jpe?g|webp|avif|gif)$/i.test(candidate)) {
    return candidate;
  }
  const image = publicUrl(candidate);
  if (!image) return "";
  const album = publicUrl(gallery.gallery_url);
  if (isPicflowHost(new URL(image).hostname) || (album && isPicflowHost(new URL(album).hostname))
      || /skkan|picflow/i.test([gallery.partner_name, gallery.source_label, candidate].join(" "))) return "";
  return image;
}

export function prepareAlbum(gallery: GalleryRecord) {
  const href = publicUrl(gallery.gallery_url);
  const url = href ? new URL(href) : null;
  const source = url?.hostname === "skkanme.picflow.com" ? 'skkan' : isIlhhRecap(href) ? 'ilhh' : '';
  const partnerId = source ? url?.pathname.match(/^\/([a-z\d_-]+)\/?$/i)?.[1] : "";
  const slug = partnerId ? `${source}-${partnerId}` : `album-${gallery.id}`;
  const approved = getApprovedGalleryMedia(slug);
  const title = gallery.title?.trim() || gallery.events?.title?.trim() || gallery.partner_name;
  const date = galleryDate(gallery);
  const images = (gallery.event_gallery_images || []).flatMap(image => {
    const src = publishedImageUrl(gallery, image.image_url);
    return src ? [{ ...image, src, thumbnail: publishedImageUrl(gallery, image.thumbnail_url) || src }] : [];
  });
  const previews = approved.previews.map((image, index) => ({
    id: -1 - index,
    image_url: image.src,
    thumbnail_url: image.src,
    caption: image.caption,
    photographer_name: image.photographer,
    src: image.src,
    thumbnail: image.src,
  }));
  return {
    ...gallery, title, date, href, slug,
    images: [...previews, ...images],
    cover: approved.cover?.src || publishedImageUrl(gallery, gallery.featured_image_url) || previews[0]?.src || images[0]?.thumbnail || "",
    coverCaption: approved.cover?.caption,
    coverCredit: approved.cover?.photographer,
  };
}

export type Album = ReturnType<typeof prepareAlbum>;

export function prepareAlbums(galleries: GalleryRecord[]) {
  return Array.from(new Map(galleries.filter(g => !g.status || g.status === "published").map(g => {
    const album = prepareAlbum(g);
    return [album.slug, album] as const;
  }).reverse()).values()).sort((a, b) => b.date.localeCompare(a.date) || Number(isIlhhRecap(b.href)) - Number(isIlhhRecap(a.href)) || a.title.localeCompare(b.title) || a.slug.localeCompare(b.slug));
}

function searchText(value: string) {
  return value.toLowerCase().replace(/\b(\d+)(?:st|nd|rd|th)\b/g, "$1").replace(/[^a-z0-9]+/g, " ").trim();
}

export function matchesAlbum(album: Album, query: string) {
  const [year, month, day] = album.date.split("-");
  const search = searchText([
    album.title, album.partner_name, album.source_label, album.description,
    album.events?.title, album.events?.venue_name, album.date, galleryDateLabel(album.date),
    year && `${Number(month)}/${Number(day)}/${year} ${Number(day)}/${Number(month)}/${year}`,
  ].join(" "));
  return searchText(query).split(" ").every(term => search.includes(term));
}

export const galleryMonths = months;
