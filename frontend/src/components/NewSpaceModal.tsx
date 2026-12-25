import { useId } from 'react'
import type { FormEvent } from 'react'
import { DrawingPicker } from '@/components/DrawingPicker'
import { useNewSpace } from '@/hooks/useNewSpace'
import { MAX_SPACE_NAME } from '@/lib/spaces'

/**
 * The New space dialog (doc/gui/spaces.md): opened from the switcher and from
 * Settings. Create sends the name and the drawing and opens the new space's
 * Dashboard; Cancel creates nothing. Rendered only while open, so it opens empty.
 */
export function NewSpaceModal({ onClose }: { onClose: () => void }) {
  const { name, setName, drawing, setDrawing, error, creating, canCreate, create } = useNewSpace()
  const fieldId = useId()

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    create()
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget && !creating) onClose() }}>
      <form className="modal" role="dialog" aria-modal="true" aria-label="New space" onSubmit={onSubmit}>
        <h2 className="modal__title">New space</h2>
        <div className="form-field">
          <label className="form-field__label" htmlFor={fieldId}>Name</label>
          <input
            id={fieldId}
            value={name}
            maxLength={MAX_SPACE_NAME}
            placeholder="Our boat"
            autoFocus
            onChange={e => setName(e.target.value)}
          />
          {error && <p className="form-field__error" role="alert">{error}</p>}
        </div>
        <div className="form-field">
          <span className="form-field__label" id="new-space-drawing-label">Drawing</span>
          <DrawingPicker value={drawing} onChange={setDrawing} label="Drawing" />
        </div>
        <div className="modal__actions">
          <button type="button" className="button button--secondary" onClick={onClose} disabled={creating}>Cancel</button>
          <button type="submit" className="button button--main" disabled={creating || !canCreate}>Create</button>
        </div>
      </form>
    </div>
  )
}
