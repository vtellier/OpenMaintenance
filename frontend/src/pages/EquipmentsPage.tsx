import { i18n } from '@lingui/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { EquipmentApi, GroupApi, TaskApi } from '@generated/api'
import { Trans } from '@lingui/react/macro'
import { apiConfig } from '@/api/config'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EquipmentAvatar } from '@/components/EquipmentAvatar'
import { EquipmentCard } from '@/components/EquipmentCard'
import { FormDialog } from '@/components/FormDialog'
import { GroupPicker } from '@/components/GroupPicker'
import { Icon } from '@/components/icons'
import { IconPicker } from '@/components/IconPicker'
import { LoadFailed } from '@/components/LoadFailed'
import { apiToday } from '@/lib/calendar-date'
import { decommissionedCount } from '@/lib/decommissioning'
import { groupHeaderLine, tasksByEquipment } from '@/lib/equipmentCard'
import type { CardLine } from '@/lib/equipmentCard'
import { canAddEquipment, newEquipmentForm, saveNewEquipment, shownIcon, commissionedAtHint, emptyReadingHint } from '@/lib/equipmentForm'
import type { NewEquipmentValues } from '@/lib/equipmentForm'
import { DEFAULT_GROUP_ICON, emptyGroupText, equipmentList, listBlocks } from '@/lib/equipmentGroups'
import {
  isCollapsed, readCollapsed, readShowDecommissioned, toggleCollapsed, writeCollapsed, writeShowDecommissioned,
} from '@/lib/equipmentsListPrefs'
import type { CollapsedGroups } from '@/lib/equipmentsListPrefs'
import { canRenameGroup, changeGroupIcon, deleteGroup, deleteGroupText, iconUnchanged, renameGroup } from '@/lib/groupForm'
import { readingFromInput } from '@/lib/hoursForm'
import { formatNumber } from '@/lib/locale'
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

  // The Add equipment form lives in its dialog, which holds its own state
  // (TaskFormModal's pattern): closing it with changes asks first
  // (doc/gui/design.md, "Common parts").
  const [showAddModal, setShowAddModal] = useState(false)

  // Remembered per browser (equipmentsListPrefs.ts).
  const [collapsed, setCollapsed] = useState<CollapsedGroups>(readCollapsed)
  const [showDecommissioned, setShowDecommissioned] = useState<boolean>(readShowDecommissioned)
  const [menuGroupId, setMenuGroupId] = useState<number | null>(null)

  const [renameTarget, setRenameTarget] = useState<GroupRow | null>(null)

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
      setError(i18n._('Failed to load the equipment'))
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
  const count = formatNumber(decommissioned)

  return (
    <section className="page">
      <div className="page__header">
        <h1><Trans id="equipment.list">Equipment</Trans></h1>
        <div className="page__header-actions">
          {decommissioned > 0 && (
            <label className="form-field__checkbox-label page__header-check">
              <input type="checkbox" checked={showDecommissioned} onChange={onToggleShowDecommissioned} /> <Trans>Show out of service ({count})</Trans>
            </label>
          )}
          <button className="button button--secondary" onClick={onAddClick}>
            <Icon name="plus" size={18} />
            <Trans>Add</Trans>
          </button>
        </div>
      </div>

      {loading && <p className="page__empty"><Trans>Loading equipment...</Trans></p>}

      {error && <LoadFailed message={error} onRetry={() => reload()} />}

      {groupError && <div className="flash flash--error">{groupError}</div>}

      {!loading && !error && equipments.length === 0 && groups.length === 0 && (
        <div className="page__empty">
          <p><Trans>Add what you maintain: an engine, a winch, a car, a boiler. Each gets its maintenance program, photos and documents.</Trans></p>
          <button className="button button--secondary" onClick={onAddClick}><Trans id="Add your first equipment">Add your first equipment</Trans></button>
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
          groups={groups}
          onGroupCreated={g => setGroups(gs => [...gs, g])}
          onClose={() => setShowAddModal(false)}
          onSaved={reload}
        />
      )}
      {renameTarget && (
        <RenameGroupModal
          group={renameTarget}
          onClose={() => setRenameTarget(null)}
          onSaved={async () => {
            setRenameTarget(null)
            await reload()
          }}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={i18n._('Delete group')}
          text={deleteGroupText(deleteTarget, equipments)}
          error={deleteError}
          busy={deleteSaving}
          onKeep={() => setDeleteTarget(null)}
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
 * The list: the ungrouped cards in one grid at the top, then the group
 * sections (equipmentList, listBlocks).
 */
function EquipmentList({ slug, groups, equipments, tasksOf, showDecommissioned, collapsed, menuGroupId, ...actions }: EquipmentListProps) {
  const entries = equipmentList(groups, equipments, { showDecommissioned })
  if (entries.length === 0) return <p className="page__empty"><Trans>No equipment in service.</Trans></p>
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
          {line && <span className={'equipment-group__line text-' + line.color}>{line.text}</span>}
        </button>
        <div className="equipment-group__menu">
          <button type="button" className="icon-button" aria-label={i18n._('Group actions')} title={i18n._('Group actions')} onClick={() => onToggleMenu(groupId)}>{'⋯'}</button>
          {menuOpen && (
            <>
              <div className="menu__backdrop" onClick={onCloseMenu}></div>
              <div className="menu">
                <button type="button" className="menu__item" onClick={() => onRename(group)}><Trans>Rename</Trans></button>
                <IconPicker current={icon} onSelect={v => onChangeIcon(group, v)} variant="menuitem" defaultIcon={DEFAULT_GROUP_ICON} />
                <button type="button" className="menu__item menu__item--danger" onClick={() => onDelete(group)}><Trans id="Delete">Delete</Trans></button>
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

interface AddEquipmentModalProps {
  slug: string
  groups: GroupRow[]
  onGroupCreated: (group: GroupRow) => void
  onClose: () => void
  /** Called once the equipment is saved without an id to open: the page reloads the list. */
  onSaved: () => void | Promise<void>
}

/**
 * "Add equipment" (doc/gui/equipments.md, "Flow: Add an equipment"), the
 * form dialog of the new look. Its state is its own, dropped when it closes;
 * closing it with changes asks first. Saving opens the new equipment's page,
 * or reloads the list when the answer carries no id.
 */
function AddEquipmentModal({ slug, groups, onGroupCreated, onClose, onSaved }: AddEquipmentModalProps) {
  const [initialForm] = useState<NewEquipmentValues>(() => newEquipmentForm())
  const [form, setForm] = useState<NewEquipmentValues>(initialForm)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = (fields: Partial<NewEquipmentValues>) => setForm({ ...form, ...fields })

  async function onSave(release: () => void) {
    if (adding || !canAddEquipment(form)) return
    setAdding(true)
    setError(null)
    const result = await saveNewEquipment(form, slug, equipmentApi)
    if (typeof result === 'string') {
      setError(result)
      setAdding(false)
      return
    }
    onClose()
    // Saving a new equipment opens its page (doc/gui/equipments.md, "Flow:
    // Add or edit an equipment"); the reload is the fallback when the answer
    // carries no id.
    if (result.id != null) {
      release()
      window.location.href = spacePath(slug, '/equipments/' + result.id)
      return
    }
    await onSaved()
  }

  return (
    <FormDialog
      title={i18n._('Add equipment')}
      initialValues={initialForm}
      values={form}
      saveLabel={i18n._('Save')}
      saveDisabled={!canAddEquipment(form)}
      onSave={onSave}
      saving={adding}
      onClose={onClose}
    >
      {error && <div className="flash flash--error">{error}</div>}
      <div className="form-field">
        <label className="form-field__label"><Trans>Name *</Trans></label>
        <input placeholder={i18n._('e.g. Main Engine')} value={form.name} onChange={e => set({ name: e.target.value })} />
      </div>
      <div className="form-field">
        <label className="form-field__label"><Trans>Notes</Trans></label>
        <textarea placeholder={i18n._('Optional notes')} value={form.description} onChange={e => set({ description: e.target.value })}></textarea>
      </div>
      <div className="form-field">
        <label className="form-field__label"><Trans>Icon</Trans></label>
        <IconPicker current={form.icon} onSelect={icon => set({ icon })} />
        <p className="form-field__hint"><Trans>Shown in lists and on Home. Defaults to 🔧.</Trans></p>
      </div>
      <div className="form-field">
        <label className="form-field__label"><Trans id="Group">Group</Trans></label>
        <GroupPicker slug={slug} groups={groups} current={form.groupId} onSelect={groupId => set({ groupId })} onCreated={onGroupCreated} />
      </div>
      <div className="form-field">
        <label className="form-field__label"><Trans id="In service since">In service since</Trans></label>
        <input type="date" aria-label={i18n._('In service since')} value={form.commissionedAt} onChange={e => set({ commissionedAt: e.target.value })} />
        <p className="form-field__hint">{commissionedAtHint()}</p>
      </div>
      <div className="toggle-row">
        <span className="toggle-row__label"><Trans id="It has an hour meter">It has an hour meter</Trans></span>
        <label className="toggle-switch">
          <input
            type="checkbox"
            aria-label={i18n._('It has an hour meter')}
            checked={form.tracksHours}
            onChange={() => set({ tracksHours: !form.tracksHours })}
          />
          <span className="toggle-slider"></span>
        </label>
      </div>
      {form.tracksHours && (
        <div className="form-field">
          <label className="form-field__label"><Trans id="Reading now">Reading now</Trans></label>
          <input type="number" min="0" aria-label={i18n._('Reading now')} value={form.hours == null ? '' : String(form.hours)} onChange={e => set({ hours: readingFromInput(e.target.value) })} />
          <p className="form-field__hint">{emptyReadingHint()}</p>
        </div>
      )}
    </FormDialog>
  )
}

interface RenameGroupModalProps {
  /** The group being renamed; its name is the form's opening value. */
  group: GroupRow
  onClose: () => void
  /** Called once the rename is saved; the page closes the dialog and reloads. */
  onSaved: () => void | Promise<void>
}

/** A group's Rename, from its menu (doc/gui/equipments.md, "Flow: Manage a group"). */
function RenameGroupModal({ group, onClose, onSaved }: RenameGroupModalProps) {
  const [initialName] = useState(() => group.name ?? '')
  const [name, setName] = useState(initialName)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSave() {
    if (saving || !canRenameGroup(name)) return
    setSaving(true)
    setError(null)
    const failure = await renameGroup(group, name, groupApi)
    if (failure === null) {
      await onSaved()
      return
    }
    setError(failure)
    setSaving(false)
  }

  return (
    <FormDialog
      title={i18n._('Rename group')}
      initialValues={{ name: initialName }}
      values={{ name }}
      saveLabel={i18n._('Save')}
      saveDisabled={!canRenameGroup(name)}
      onSave={onSave}
      saving={saving}
      onClose={onClose}
    >
      {error && <div className="flash flash--error">{error}</div>}
      <div className="form-field">
        <label className="form-field__label"><Trans>Name *</Trans></label>
        <input aria-label={i18n._('Group name')} value={name} onChange={e => setName(e.target.value)} />
      </div>
    </FormDialog>
  )
}
