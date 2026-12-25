import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { FormDialog } from './FormDialog'

// doc/gui/design.md, "Common parts": a form is a dialog on a computer, a
// full-screen sheet on a phone, with Save always in view. Closing it with
// changes asks first (lib/formDialog.ts pins the rule and the question;
// LeaveWithoutSaving.test.tsx pins the question's markup).
describe('the form dialog of the new look', () => {
  const html = renderToStaticMarkup(
    <FormDialog
      title="Edit task"
      initialValues={{ name: 'Oil' }}
      values={{ name: 'Oil' }}
      saveLabel="Save"
      onSave={() => {}}
      onClose={() => {}}
    >
      <label>
        Name
        <input value="Oil" readOnly />
      </label>
    </FormDialog>,
  )

  test('it is a dialog named by its title, and a sheet on a phone', () => {
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-modal="true"')
    expect(html).toContain('aria-label="Edit task"')
    expect(html).toContain('dialog--sheet')
    expect(html).toContain('class="dialog__title"')
  })

  test('the fields are in the body, and the actions with Save come after', () => {
    expect(html).toContain('class="dialog__body"')
    expect(html).toContain('Name')
    expect(html).toContain('class="dialog__actions"')
    expect(html.indexOf('dialog__body')).toBeLessThan(html.indexOf('dialog__actions'))
    expect(html).toMatch(/<button type="button" class="button button--main"[^>]*>Save<\/button>/)
  })

  test('Cancel closes, as a text-only button', () => {
    expect(html).toMatch(/<button type="button" class="button button--text"[^>]*>Cancel<\/button>/)
  })

  test('the save button is disabled and says so while saving', () => {
    const saving = renderToStaticMarkup(
      <FormDialog
        title="Edit task"
        initialValues={{}}
        values={{}}
        saveLabel="Save"
        onSave={() => {}}
        onClose={() => {}}
        saving
      >
        <p>Fields</p>
      </FormDialog>,
    )
    expect(saving).toMatch(/<button type="button" class="button button--main" disabled="">Saving\.\.\.<\/button>/)
  })

  test('the save button waits, disabled, while the form cannot be saved', () => {
    const waiting = renderToStaticMarkup(
      <FormDialog
        title="Edit task"
        initialValues={{}}
        values={{}}
        saveLabel="Save"
        saveDisabled
        onSave={() => {}}
        onClose={() => {}}
      >
        <p>Fields</p>
      </FormDialog>,
    )
    expect(waiting).toMatch(/<button type="button" class="button button--main" disabled="">Save<\/button>/)
  })

  test('actionsStart sits at the start of the actions row, before Cancel', () => {
    const withCount = renderToStaticMarkup(
      <FormDialog
        title="Export tasks"
        initialValues={{}}
        values={{}}
        saveLabel="Copy (2)"
        onSave={() => {}}
        onClose={() => {}}
        actionsStart={<span className="export-footer__count">2 selected</span>}
      >
        <p>Fields</p>
      </FormDialog>,
    )
    const actions = withCount.slice(withCount.indexOf('dialog__actions'))
    expect(actions.indexOf('2 selected')).toBeLessThan(actions.indexOf('Cancel'))
    expect(actions.indexOf('Cancel')).toBeLessThan(actions.indexOf('Copy (2)'))
  })
})
