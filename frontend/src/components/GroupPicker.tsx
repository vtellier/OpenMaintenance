import { i18n } from '@lingui/core'
import { useState } from 'react'
import { GroupApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { IconPicker } from '@/components/IconPicker'
import { byName, DEFAULT_GROUP_ICON, groupOptionLabel } from '@/lib/equipmentGroups'
import { canCreateGroup, newGroupForm, NewGroupValues, saveNewGroup } from '@/lib/groupForm'
import { GroupRow } from '@/lib/rows'

const groupApi = new GroupApi(apiConfig)

/** The select's value for "+ New group". */
const NEW_GROUP = 'new'

export interface GroupPickerProps {
  /** The space a new group is created in. */
  slug: string
  groups: GroupRow[]
  /** The group picked, or null for "No group". */
  current: number | null
  onSelect: (groupId: number | null) => void
  /** Called with a group "+ New group" just created, before it is selected. */
  onCreated: (group: GroupRow) => void
}

/**
 * The Group field of the equipment create and edit forms
 * (doc/gui/equipments.md, "The Group picker"): "No group", the groups
 * alphabetically, then "+ New group", which opens an inline form that creates
 * the group at once and selects it.
 */
export function GroupPicker({ slug, groups, current, onSelect, onCreated }: GroupPickerProps) {
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<NewGroupValues>(newGroupForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  let value = ''
  if (creating) value = NEW_GROUP
  else if (current != null) value = String(current)

  function chooseGroup(next: string) {
    if (next === NEW_GROUP) {
      setCreating(true)
      setForm(newGroupForm())
      setError(null)
      return
    }
    setCreating(false)
    onSelect(next ? parseInt(next, 10) : null)
  }

  function onCancel() {
    setCreating(false)
  }

  async function onCreate() {
    if (saving || !canCreateGroup(form)) return
    setSaving(true)
    setError(null)
    const result = await saveNewGroup(form, slug, groupApi)
    if ('group' in result) {
      onCreated(result.group)
      onSelect(result.group.id ?? null)
      setCreating(false)
    } else {
      setError(result.error)
    }
    setSaving(false)
  }

  return (
    <>
      <select aria-label={i18n._('Group')} value={value} onChange={e => chooseGroup(e.target.value)}>
        <option value="">{i18n._('No group')}</option>
        {[...groups].sort(byName).map(g => (
          <option key={g.id} value={String(g.id)}>{groupOptionLabel(g)}</option>
        ))}
        <option value={NEW_GROUP}>{i18n._('+ New group')}</option>
      </select>
      {creating && (
        <div className="group-picker__new">
          {error && <div className="flash flash--error">{error}</div>}
          <div className="group-picker__row">
            <IconPicker current={form.icon} onSelect={icon => setForm(f => ({ ...f, icon }))} defaultIcon={DEFAULT_GROUP_ICON} />
            <input
              aria-label={i18n._('New group name')}
              placeholder={i18n._('e.g. Winches')}
              value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })}
            />
          </div>
          <div className="group-picker__actions">
            <button type="button" className="button button--secondary" onClick={onCancel}>{i18n._('Cancel')}</button>
            <button type="button" className="button button--main" onClick={onCreate} disabled={saving || !canCreateGroup(form)}>
              {saving ? i18n._('Creating...') : i18n._('Create')}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
