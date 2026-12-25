import type { SpaceDrawing } from '@generated/api/models/SpaceDrawing'
import { DRAWINGS } from '@/components/HomeDrawing'
import { DRAWING_OPTIONS } from '@/lib/spaces'

// The drawing picker of the New space dialog and the space page
// (doc/gui/spaces.md, "New space", "Space page"): Boat, Car, House or None,
// each shown small. None, the default, shows no drawing.

interface DrawingPickerProps {
  /** The chosen drawing. */
  value: SpaceDrawing
  /** Called with the drawing the user picks. */
  onChange: (drawing: SpaceDrawing) => void
  /** The accessible name of the group. */
  label: string
}

/** A small preview of a drawing, on the deep background it is drawn for. */
function DrawingPreview({ drawing }: { drawing: SpaceDrawing }) {
  if (drawing === 'none') {
    return <span className="drawing-picker__none" aria-hidden="true" />
  }
  return (
    <svg
      className="drawing-picker__preview"
      aria-hidden="true"
      width="48"
      height="38"
      viewBox="0 0 190 150"
      preserveAspectRatio="xMidYMid slice"
    >
      <rect width="190" height="150" fill="var(--deep)" />
      {DRAWINGS[drawing]}
    </svg>
  )
}

/** The drawing picker: one button per drawing, the chosen one pressed. */
export function DrawingPicker({ value, onChange, label }: DrawingPickerProps) {
  return (
    <div className="drawing-picker" role="group" aria-label={label}>
      {DRAWING_OPTIONS.map(o => (
        <button
          key={o.value}
          type="button"
          className="drawing-picker__option"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          <DrawingPreview drawing={o.value} />
          <span className="drawing-picker__label">{o.label}</span>
        </button>
      ))}
    </div>
  )
}
