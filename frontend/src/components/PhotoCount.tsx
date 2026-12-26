import { photoCountOnPicture, photoCountWords } from '@/lib/photos'

/**
 * The number of photos on a past-work row's picture (doc/gui/photos.md,
 * "Where they show"): a pill over the bottom right corner of the 52 px
 * picture from 2 photos up, nothing at 1 photo or none. The History rows,
 * the equipment page's Done before and the task page's Done N times render
 * it inside their picture tile, which is positioned. It reads as an image
 * labelled "2 photos", so the row's name says the count in words and never
 * a bare "2".
 */
export function PhotoCount({ count }: { count: number | null | undefined }) {
  const shown = photoCountOnPicture(count)
  if (shown === null) return null
  return (
    <span className="photo-count" role="img" aria-label={photoCountWords(shown)}>
      {shown}
    </span>
  )
}
