import type { ChangeEvent } from 'react'

interface MainPhotoButtonProps {
  className: string
  /** "Add its photo" or "Change". */
  label: string
  /** What the label says while the file picked here uploads. */
  busyLabel: string
  busy: boolean
  disabled?: boolean
  /** The equipment has photos to choose from: the chooser opens. */
  choosable: boolean
  onOpen: () => void
  /** Without any, the file picker opens at once. */
  onFile: (e: ChangeEvent<HTMLInputElement>) => void
}

/**
 * "Add its photo" and "Change" of an equipment's main photo (doc/gui/photos.md,
 * "Main photo"): the chooser, or the device's file picker when there is no
 * photo to choose from.
 */
export function MainPhotoButton({ className, label, busyLabel, busy, disabled = false, choosable, onOpen, onFile }: MainPhotoButtonProps) {
  if (choosable) {
    return <button type="button" className={className} onClick={onOpen} disabled={busy || disabled}>{label}</button>
  }
  return (
    <label className={className}>
      {busy ? busyLabel : label}
      <input type="file" accept="image/*" className="visually-hidden" onChange={onFile} disabled={busy || disabled} />
    </label>
  )
}
