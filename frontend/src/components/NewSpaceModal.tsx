import { useId } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import type { SpaceDrawing } from '@generated/api/models/SpaceDrawing'
import { DrawingPicker } from '@/components/DrawingPicker'
import { FormDialog } from '@/components/FormDialog'
import { useNewSpace } from '@/hooks/useNewSpace'
import { MAX_SPACE_NAME } from '@/lib/spaces'

/**
 * The New space dialog (doc/gui/spaces.md): opened from the switcher and from
 * Settings. Create sends the name and the drawing and opens the new space's
 * Dashboard; Cancel creates nothing. It is the shared FormDialog (doc/gui/
 * design.md, "Common parts"): a dialog on a computer, a full-screen sheet on
 * a phone, Escape and Cancel asking Leave without saving? when a field
 * changed, and the focus taken and kept inside. Rendered only while open, so
 * it opens empty.
 */
export function NewSpaceModal({ onClose }: { onClose: () => void }) {
  const { name, setName, drawing, setDrawing, error, creating, canCreate, create } = useNewSpace()
  const fieldId = useId()
  // The values the form opened with: closing with changes asks first.
  const opened: { name: string; drawing: SpaceDrawing } = { name: '', drawing: 'none' }

  return (
    <FormDialog
      title={i18n._('New space')}
      initialValues={opened}
      values={{ name, drawing }}
      saveLabel={i18n._('Create')}
      saveDisabled={!canCreate}
      // Closed before the Dashboard opens: a page that holds something else may
      // ask first, and the user stay.
      onSave={release => create(() => { release(); onClose() })}
      saving={creating}
      onClose={onClose}
    >
      <div className="form-field">
        <label className="form-field__label" htmlFor={fieldId}><Trans>Name</Trans></label>
        <input
          id={fieldId}
          value={name}
          maxLength={MAX_SPACE_NAME}
          placeholder={i18n._('Our boat')}
          autoFocus
          onChange={e => setName(e.target.value)}
        />
        {error && <p className="form-field__error" role="alert">{error}</p>}
      </div>
      <div className="form-field">
        <span className="form-field__label" id="new-space-drawing-label"><Trans>Drawing</Trans></span>
        <DrawingPicker value={drawing} onChange={setDrawing} label={i18n._('Drawing')} />
      </div>
    </FormDialog>
  )
}
