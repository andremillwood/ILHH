type ApprovedGalleryAsset = {
  src: `/gallery-media/${string}`;
  caption: string;
  photographer: string;
};

type ApprovedAlbumMedia = {
  cover?: ApprovedGalleryAsset;
  previews?: readonly ApprovedGalleryAsset[];
};

// Empty by design. Add only with the photographer's explicit permission for
// the stated use, credit and local hosting. Key by stable skkan-<Picflow ID>.
// Select at most six previews. Do not copy a public partner album into this map.
const approvedGalleryMedia: Record<string, ApprovedAlbumMedia> = {};

const localPhoto = /^\/gallery-media\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:avif|jpe?g|png|webp)$/i;

export function getApprovedGalleryMedia(slug: string) {
  const album = Object.prototype.hasOwnProperty.call(approvedGalleryMedia, slug) ? approvedGalleryMedia[slug] : undefined;
  const eligible = (entry: ApprovedGalleryAsset | undefined): entry is ApprovedGalleryAsset =>
    Boolean(entry && localPhoto.test(entry.src) && entry.caption.trim() && entry.photographer.trim());
  return {
    cover: eligible(album?.cover) ? album.cover : undefined,
    previews: (album?.previews || []).filter(eligible).slice(0, 6),
  };
}
