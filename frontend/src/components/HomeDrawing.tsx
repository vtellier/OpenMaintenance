import type { ReactNode } from 'react'
import type { SpaceDrawing } from '@generated/api/models/SpaceDrawing'

// The space's drawing of Home's header (doc/spaces.md, "Drawing";
// doc/gui/dashboard.md, "Header"): boat, car, house, or none for a plain
// header. Decoration on the deep background, on the right, so it is hidden
// from assistive technology. The boat is the drawing of the approved
// prototype; the car and the house are drawn in the same flat style, the
// prototype drawing the boat only.

export const DRAWINGS: Record<Exclude<SpaceDrawing, 'none'>, ReactNode> = {
  boat: (
    <>
      <circle cx="150" cy="38" r="20" fill="#ffd27a" />
      <path d="M96 16v92" stroke="#fff" strokeWidth="4" />
      <path d="M101 20l50 82h-50z" fill="#fff" />
      <path d="M91 34L54 102h37z" fill="#ff7a59" />
      <path d="M38 110h122l-16 24H56z" fill="#f4f7f8" />
      <path d="M44 119h110l-10 15H56z" fill="#b9d3d8" />
      <path d="M0 134q12-8 24 0t24 0 24 0 24 0 24 0 24 0 24 0 24 0v16H0z" fill="#2c7d8f" />
    </>
  ),
  car: (
    <>
      <rect x="0" y="138" width="190" height="12" fill="#2c7d8f" />
      <path d="M60 104l16-28h40l20 28z" fill="#f4f7f8" />
      <path d="M70 100l11-19h13v19z" fill="#b9d3d8" />
      <path d="M102 81h8l15 19h-23z" fill="#b9d3d8" />
      <rect x="22" y="102" width="146" height="26" rx="9" fill="#ff7a59" />
      <rect x="22" y="112" width="146" height="6" fill="#f4f7f8" />
      <circle cx="58" cy="130" r="14" fill="#2d434c" />
      <circle cx="58" cy="130" r="5" fill="#b9d3d8" />
      <circle cx="132" cy="130" r="14" fill="#2d434c" />
      <circle cx="132" cy="130" r="5" fill="#b9d3d8" />
    </>
  ),
  house: (
    <>
      <rect x="0" y="138" width="190" height="12" fill="#2c7d8f" />
      <rect x="126" y="40" width="14" height="26" fill="#2d434c" />
      <path d="M95 22L32 76h126z" fill="#ff7a59" />
      <rect x="46" y="76" width="98" height="62" fill="#f4f7f8" />
      <rect x="84" y="102" width="24" height="36" fill="#ff7a59" />
      <rect x="58" y="88" width="18" height="16" fill="#b9d3d8" />
      <rect x="116" y="88" width="18" height="16" fill="#b9d3d8" />
    </>
  ),
}

interface HomeDrawingProps {
  /** The space's drawing; absent or `none` gives a plain header. */
  drawing?: SpaceDrawing
}

/** The space's drawing of Home's header, on the right of the deep background. */
export function HomeDrawing({ drawing }: HomeDrawingProps) {
  if (drawing == null || drawing === 'none') return null
  return (
    <svg
      className="home-header__drawing"
      aria-hidden="true"
      width="190"
      height="150"
      viewBox="0 0 190 150"
    >
      {DRAWINGS[drawing]}
    </svg>
  )
}
