import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { EquipmentApi, GroupApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { Card } from '@/components/Card'
import { EquipmentAvatar } from '@/components/EquipmentAvatar'
import { GroupPicker } from '@/components/GroupPicker'
import { Icon } from '@/components/icons'
import { IconPicker } from '@/components/IconPicker'
import { LoadFailed } from '@/components/LoadFailed'
import { apiToday } from '@/lib/calendar-date'
import { decommissionedCount, isDecommissioned } from '@/lib/decommissioning'
import { cardStatusLine, groupHeaderLine, tasksByEquipment } from '@/lib/equipmentCard'
import type { CardLine } from '@/lib/equipmentCard'
import { canAddEquipment, newEquipmentForm, saveNewEquipment, shownIcon, COMMISSIONED_AT_HINT, EMPTY_READING_HINT } from '@/lib/equipmentForm'
import type { NewEquipmentValues } from '@/lib/equipmentForm'
import { DEFAULT_GROUP_ICON, emptyGroupText, equipmentList, listBlocks } from '@/lib/equipmentGroups'
import {
  isCollapsed, readCollapsed, readShowDecommissioned, toggleCollapsed, writeCollapsed, writeShowDecommissioned,
} from '@/lib/equipmentsListPrefs'
import type { CollapsedGroups } from '@/lib/equipmentsListPrefs'
import { canRenameGroup, changeGroupIcon, deleteGroup, deleteGroupText, iconUnchanged, renameGroup } from '@/lib/groupForm'
import { readingFromInput } from '@/lib/hoursForm'
import { photoThumbnailUrl } from '@/lib/photos'
import { toEquipmentRow, toGroupRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, GroupRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const groupApi = new GroupApi(apiConfig)

/**
 * The Equipments list: cards with the one line on how each equipment stands,
 * group sections whose header shows the worst line among their cards, "Show
 * out of service", "Add", and each group's menu (Rename, Change icon, Delete)
 * (doc/gui/equipments.md, "Equipments list").
 */
export function EquipmentsPage({ slug }: { slug: string }) {
  const [equipments, setEquipments] = useState<EquipmentRow[]>([])
  const [groups, setGroups] = useState<GroupRow[]>([])
  const [tasksOf, setTasksOf] = useState<Record<number, TaskRow[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // The Add equipment form lives here, not in its modal, so Cancel keeps
  // what was typed for the next open; a save empties it.
  const [showAddModal, setShowAddModal] = useState(false)
  const [addForm, setAddForm] = useState<NewEquipmentValues>(newEquipmentForm)
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  // Remembered per browser (equipmentsListPrefs.ts).
  const [collapsed, setCollapsed] = useState<CollapsedGroups>(readCollapsed)
  const [showDecommissioned, setShowDecommissioned] = useState<boolean>(readShowDecommissioned)
  const [menuGroupId, setMenuGroupId] = useState<number | null>(null)

  const [renameTarget, setRenameTarget] = useState<GroupRow | null>(null)
  const [renameName, setRenameName] = useState('')
  const [renameSaving, setRenameSaving] = useState(false)
  const [renameError, setRenameError] = useState<string | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<GroupRow | null>(null)
  const [deleteSaving, setDeleteSaving] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const [groupError, setGroupError] = useState<string | null>(null)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state; leaving the page
  // counts too, so a reload still in flight when it goes sets nothing (#214,
  // as on Equipment detail, #196).
  const reloads = useRef(0)

  // Every load, a reload included, shows "Loading equipment..." in place of
  // the list until it is done.
  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    setLoading(true)
    setError(null)
    try {
      const [eqs, ts, gs] = await Promise.all([
        equipmentApi.listEquipments({ slug }, { signal }),
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
        groupApi.listGroups({ slug }, { signal }),
      ])
      if (signal?.aborted || call !== reloads.current) return
      setGroups(gs.map(toGroupRow))
      setEquipments(eqs.map(toEquipmentRow))
      setTasksOf(tasksByEquipment(ts.map(toTaskRow)))
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setError('Failed to load the equipment')
    }
    setLoading(false)
  }, [slug])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  async function onSaveAdd() {
    if (adding || !canAddEquipment(addForm)) return
    setAdding(true)
    setAddError(null)
    const result = await saveNewEquipment(addForm, slug, equipmentApi)
    if (typeof result === 'string') {
      setAddError(result)
      setAdding(false)
      return
    }
    setShowAddModal(false)
    setAddForm(newEquipmentForm())
    // Saving a new equipment opens its page (doc/gui/equipments.md, "Flow:
    // Add or edit an equipment"); the reload is the fallback when the answer
    // carries no id.
    if (result.id != null) {
      window.location.href = spacePath(slug, '/equipments/' + result.id)
      return
    }
    await reload()
    setAdding(false)
  }

  function onToggleShowDecommissioned() {
    const next = !showDecommissioned
    setShowDecommissioned(next)
    writeShowDecommissioned(next)
  }

  function toggleGroup(groupId: number) {
    const next = toggleCollapsed(collapsed, groupId)
    setCollapsed(next)
    writeCollapsed(next)
  }

  function openRename(group: GroupRow) {
    setMenuGroupId(null)
    setRenameTarget(group)
    setRenameName(group.name ?? '')
    setRenameError(null)
  }

  async function onConfirmRename() {
    if (!renameTarget || renameSaving || !canRenameGroup(renameName)) return
    setRenameSaving(true)
    setRenameError(null)
    const failure = await renameGroup(renameTarget, renameName, groupApi)
    if (failure === null) {
      setRenameTarget(null)
      await reload()
    } else {
      setRenameError(failure)
    }
    setRenameSaving(false)
  }

  async function changeIcon(group: GroupRow, icon: string) {
    setMenuGroupId(null)
    if (iconUnchanged(group, icon)) return
    setGroupError(null)
    const failure = await changeGroupIcon(group, icon, groupApi)
    if (failure === null) await reload()
    else setGroupError(failure)
  }

  function openDelete(group: GroupRow) {
    setMenuGroupId(null)
    setDeleteTarget(group)
    setDeleteError(null)
  }

  async function onConfirmDeleteGroup() {
    if (!deleteTarget || deleteSaving) return
    setDeleteSaving(true)
    setDeleteError(null)
    const failure = await deleteGroup(deleteTarget, groupApi)
    if (failure === null) {
      setDeleteTarget(null)
      await reload()
    } else {
      setDeleteError(failure)
    }
    setDeleteSaving(false)
  }

  function onAddClick() {
    setShowAddModal(true)
  }

  const decommissioned = decommissionedCount(equipments)

  return (
    <section className="page">
      <div className="page__header">
        <h1>Equipment</h1>
        <div className="page__header-actions">
          {decommissioned > 0 && (
            <label className="form-field__checkbox-label">
              <input type="checkbox" checked={showDecommissioned} onChange={onToggleShowDecommissioned} /> Show out of service ({decommissioned})
            </label>
          )}
          <button className="btn btn--accent" onClick={onAddClick}>
            <Icon name="plus" size={18} />
            Add
          </button>
        </div>
      </div>

      {loading && <p className="page__empty">Loading equipment...</p>}

      {error && <LoadFailed message={error} onRetry={() => reload()} />}

      {groupError && <div className="flash flash--error">{groupError}</div>}

      {!loading && !error && equipments.length === 0 && groups.length === 0 && (
        <div className="page__empty">
          <p>Add what you maintain: an engine, a winch, a car, a boiler. Each gets its maintenance program, photos and documents.</p>
          <button className="btn btn--accent" onClick={onAddClick}>Add your first equipment</button>
        </div>
      )}

      {!loading && (equipments.length > 0 || groups.length > 0) && (
        <EquipmentList
          slug={slug}
          groups={groups}
          equipments={equipments}
          tasksOf={tasksOf}
          showDecommissioned={showDecommissioned}
          collapsed={collapsed}
          menuGroupId={menuGroupId}
          onToggleGroup={toggleGroup}
          onToggleMenu={groupId => setMenuGroupId(id => id === groupId ? null : groupId)}
          onCloseMenu={() => setMenuGroupId(null)}
          onRename={openRename}
          onChangeIcon={changeIcon}
          onDelete={openDelete}
        />
      )}

      {showAddModal && (
        <AddEquipmentModal
          slug={slug}
          form={addForm}
          groups={groups}
          error={addError}
          adding={adding}
          onChange={setAddForm}
          onGroupCreated={g => setGroups(gs => [...gs, g])}
          onCancel={() => setShowAddModal(false)}
          onSave={onSaveAdd}
        />
      )}
      {renameTarget && (
        <RenameGroupModal
          name={renameName}
          error={renameError}
          saving={renameSaving}
          onChange={setRenameName}
          onCancel={() => setRenameTarget(null)}
          onSave={onConfirmRename}
        />
      )}
      {deleteTarget && (
        <DeleteGroupModal
          text={deleteGroupText(deleteTarget, equipments)}
          error={deleteError}
          deleting={deleteSaving}
          onCancel={() => setDeleteTarget(null)}
          onDelete={onConfirmDeleteGroup}
        />
      )}
    </section>
  )
}

/** The actions of a group's section header. */
interface GroupActions {
  onToggleGroup: (groupId: number) => void
  onToggleMenu: (groupId: number) => void
  onCloseMenu: () => void
  onRename: (group: GroupRow) => void
  onChangeIcon: (group: GroupRow, icon: string) => void
  onDelete: (group: GroupRow) => void
}

interface EquipmentListProps extends GroupActions {
  slug: string
  groups: GroupRow[]
  equipments: EquipmentRow[]
  tasksOf: Record<number, TaskRow[]>
  showDecommissioned: boolean
  collapsed: CollapsedGroups
  menuGroupId: number | null
}

/**
 * The list: group sections and runs of ungrouped cards, sorted together
 * (equipmentList), each run in one grid between the sections (listBlocks).
 */
function EquipmentList({ slug, groups, equipments, tasksOf, showDecommissioned, collapsed, menuGroupId, ...actions }: EquipmentListProps) {
  const entries = equipmentList(groups, equipments, { showDecommissioned })
  if (entries.length === 0) return <p className="page__empty">No equipment in service.</p>
  const cards = (list: EquipmentRow[]) => list.map(eq => (
    <EquipmentCard key={eq.id} slug={slug} eq={eq} tasks={tasksOf[eq.id!] || []} />
  ))

  return (
    <div className="equipment-list">
      {listBlocks(entries).map(block => block.kind === 'cards'
        ? <div key={'cards-' + block.equipments[0].id} className="equipment-grid">{cards(block.equipments)}</div>
        : (
          <GroupSection
            key={'group-' + block.group.id}
            group={block.group}
            hidden={block.hidden}
            line={groupHeaderLine(block.equipments.map(eq => ({ tasks: tasksOf[eq.id!] || [], equipment: eq })))}
            count={block.equipments.length}
            collapsed={isCollapsed(collapsed, block.group.id!)}
            menuOpen={menuGroupId === block.group.id}
            {...actions}
          >
            {cards(block.equipments)}
          </GroupSection>
        ))}
    </div>
  )
}

interface GroupSectionProps extends GroupActions {
  group: GroupRow
  /** How many of its equipments are decommissioned and not shown. */
  hidden: number
  /** The worst line among its cards (groupHeaderLine), none when all is well. */
  line: CardLine | null
  /** How many of its equipments the section shows. */
  count: number
  collapsed: boolean
  menuOpen: boolean
  /** Its cards. */
  children: ReactNode
}

/** A group's collapsible section: its header, with its menu, then its cards. */
function GroupSection({
  group, hidden, line, count, collapsed, menuOpen, children, onToggleGroup, onToggleMenu, onCloseMenu, onRename, onChangeIcon, onDelete,
}: GroupSectionProps) {
  const groupId = group.id!
  const icon = shownIcon(group.icon, DEFAULT_GROUP_ICON)

  return (
    <section className="equipment-group">
      <div className="equipment-group__header">
        <button type="button" className="equipment-group__toggle" aria-expanded={!collapsed} onClick={() => onToggleGroup(groupId)}>
          <span className="equipment-group__chevron" aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
          <EquipmentAvatar icon={icon} />
          <span className="equipment-group__name">{group.name}</span>
          <span className="equipment-group__count">{'· ' + count}</span>
          {line && <span className={'text-' + line.color}>{line.text}</span>}
        </button>
        <div className="equipment-group__menu">
          <button type="button" className="btn btn--small" aria-label="Group actions" title="Group actions" onClick={() => onToggleMenu(groupId)}>{'⋯'}</button>
          {menuOpen && (
            <>
              <div className="menu__backdrop" onClick={onCloseMenu}></div>
              <div className="menu">
                <button type="button" className="menu__item" onClick={() => onRename(group)}>Rename</button>
                <IconPicker current={icon} onSelect={v => onChangeIcon(group, v)} variant="menuitem" defaultIcon={DEFAULT_GROUP_ICON} />
                <button type="button" className="menu__item menu__item--danger" onClick={() => onDelete(group)}>Delete</button>
              </div>
            </>
          )}
        </div>
      </div>
      {!collapsed && (count > 0
        ? <div className="equipment-grid">{children}</div>
        : <p className="equipment-group__empty">{emptyGroupText(hidden)}</p>)}
    </section>
  )
}

interface EquipmentCardProps {
  slug: string
  eq: EquipmentRow
  /** The equipment's tasks. */
  tasks: TaskRow[]
}

/**
 * An equipment's card (doc/gui/equipments.md, "Card"): its photo or emoji,
 * its name and the one line on how it stands; it opens the equipment page.
 */
function EquipmentCard({ slug, eq, tasks }: EquipmentCardProps) {
  const line = cardStatusLine(tasks, eq)
  // A photo missing on the server falls back to the emoji, as no photo would.
  const photo = eq.photo != null && !eq.photo.missing ? eq.photo : null

  return (
    <Card
      href={spacePath(slug, '/equipments/' + eq.id)}
      picture={photo != null
        ? <img src={photoThumbnailUrl(photo.url)} alt={eq.name ?? ''} />
        : <span className="card__emoji" aria-hidden="true">{shownIcon(eq.icon)}</span>}
      title={eq.name ?? ''}
      line={<span className={'text-' + line.color}>{line.text}</span>}
      dimmed={isDecommissioned(eq)}
    />
  )
}

interface AddEquipmentModalProps {
  slug: string
  form: NewEquipmentValues
  groups: GroupRow[]
  error: string | null
  adding: boolean
  onChange: (form: NewEquipmentValues) => void
  onGroupCreated: (group: GroupRow) => void
  onCancel: () => void
  onSave: () => void
}

/** "Add equipment" (doc/gui/equipments.md, "Flow: Add an equipment"). */
function AddEquipmentModal({ slug, form, groups, error, adding, onChange, onGroupCreated, onCancel, onSave }: AddEquipmentModalProps) {
  const set = (fields: Partial<NewEquipmentValues>) => onChange({ ...form, ...fields })

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="modal">
        <h2 className="modal__title">Add equipment</h2>
        {error && <div className="flash flash--error">{error}</div>}
        <div className="form-field">
          <label className="form-field__label">Name *</label>
          <input placeholder="e.g. Main Engine" value={form.name} onChange={e => set({ name: e.target.value })} />
        </div>
        <div className="form-field">
          <label className="form-field__label">Notes</label>
          <textarea placeholder="Optional notes" value={form.description} onChange={e => set({ description: e.target.value })}></textarea>
        </div>
        <div className="form-field">
          <label className="form-field__label">Icon</label>
          <IconPicker current={form.icon} onSelect={icon => set({ icon })} />
          <p className="form-field__hint">Shown in lists and on Home. Defaults to 🔧.</p>
        </div>
        <div className="form-field">
          <label className="form-field__label">Group</label>
          <GroupPicker slug={slug} groups={groups} current={form.groupId} onSelect={groupId => set({ groupId })} onCreated={onGroupCreated} />
        </div>
        <div className="form-field">
          <label className="form-field__label">In service since</label>
          <input type="date" aria-label="In service since" value={form.commissionedAt} onChange={e => set({ commissionedAt: e.target.value })} />
          <p className="form-field__hint">{COMMISSIONED_AT_HINT}</p>
        </div>
        <div className="toggle-row">
          <span className="toggle-row__label">It has an hour meter</span>
          <label className="toggle-switch">
            <input
              type="checkbox"
              aria-label="It has an hour meter"
              checked={form.tracksHours}
              onChange={() => set({ tracksHours: !form.tracksHours })}
            />
            <span className="toggle-slider"></span>
          </label>
        </div>
        {form.tracksHours && (
          <div className="form-field">
            <label className="form-field__label">Reading now</label>
            <input type="number" min="0" aria-label="Reading now" value={form.hours == null ? '' : String(form.hours)} onChange={e => set({ hours: readingFromInput(e.target.value) })} />
            <p className="form-field__hint">{EMPTY_READING_HINT}</p>
          </div>
        )}
        <div className="modal__actions">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn btn--accent" onClick={onSave} disabled={adding || !canAddEquipment(form)}>
            {adding ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

interface RenameGroupModalProps {
  name: string
  error: string | null
  saving: boolean
  onChange: (name: string) => void
  onCancel: () => void
  onSave: () => void
}

/** A group's Rename, from its menu. */
function RenameGroupModal({ name, error, saving, onChange, onCancel, onSave }: RenameGroupModalProps) {
  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="modal">
        <h2 className="modal__title">Rename group</h2>
        {error && <div className="flash flash--error">{error}</div>}
        <div className="form-field">
          <label className="form-field__label">Name *</label>
          <input aria-label="Group name" value={name} onChange={e => onChange(e.target.value)} />
        </div>
        <div className="modal__actions">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn btn--accent" onClick={onSave} disabled={saving || !canRenameGroup(name)}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

interface DeleteGroupModalProps {
  /** The question, with the group's name and how many equipments it keeps (deleteGroupText). */
  text: string
  error: string | null
  deleting: boolean
  onCancel: () => void
  onDelete: () => void
}

/** A group's Delete, from its menu: its equipments are kept, with no group. */
function DeleteGroupModal({ text, error, deleting, onCancel, onDelete }: DeleteGroupModalProps) {
  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="modal">
        <h2 className="modal__title">Delete group</h2>
        {error && <div className="flash flash--error">{error}</div>}
        <p className="confirm-text">{text}</p>
        <div className="modal__actions">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn btn--danger" onClick={onDelete} disabled={deleting}>
            {deleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}
