import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Space } from '@generated/api/models/Space'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { Card } from '@/components/Card'
import { EquipmentAvatar } from '@/components/EquipmentAvatar'
import { FullInterventionModal } from '@/components/FullInterventionModal'
import { HomeDrawing } from '@/components/HomeDrawing'
import { Icon } from '@/components/icons'
import { ListRow } from '@/components/ListRow'
import { Message } from '@/components/Message'
import { SetAsideFormModal } from '@/components/SetAsideFormModal'
import { SpaceSwitcher } from '@/components/SpaceSwitcher'
import { apiToday, longDateText, today } from '@/lib/calendar-date'
import { blockTasks, dueLine, dueTaskBlocks } from '@/lib/dashboard'
import type { DueTaskBlock } from '@/lib/dashboard'
import { DO_NEXT_CARDS, doNextEmptyText, doNextTasks, mayBeOverdue, overdueCountText, seeMoreText } from '@/lib/doNext'
import { shownIcon } from '@/lib/equipmentForm'
import { statusBadge } from '@/lib/equipmentGroups'
import { formatHours } from '@/lib/format'
import { bannerRowClasses, freshnessBanner, sameHoursReading, saveSameHours } from '@/lib/hourMeterFreshness'
import { lacksReading, NO_READING_TEXT } from '@/lib/incomplete'
import { logWorkHref } from '@/lib/logWorkStep1'
import { photoThumbnailUrl } from '@/lib/photos'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, SetAsideRow, TaskRow } from '@/lib/rows'
import { SET_ASIDE_MESSAGE, bringBack, saveSetAside, setAsideInputOfRow } from '@/lib/setAside'
import { spacePath } from '@/lib/spaceAddress'
import { showSwitcher } from '@/lib/spaces'
import { timingText } from '@/lib/timingText'
import { relativeTime } from '@/lib/timestamp'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

interface DashboardPageProps {
  slug: string
  /** The current space's name, for Home's header; null when the list could not be read. */
  spaceName: string | null
  /** The account's spaces, for the switcher and the drawing of Home's header; null when the list could not be read. */
  spaces: ReadonlyArray<Space> | null
}

/**
 * The Dashboard: Home's header (the space's name — the switcher with two
 * spaces or more —, today's date, the space's drawing, and on a phone the
 * Settings gear), then Do next (the overdue tasks not set aside, the first
 * three as cards, the rest unfolded as rows), then the hour-meter freshness
 * banner, then the due tasks that are not overdue, grouped by equipment
 * (doc/gui/dashboard.md).
 */
export function DashboardPage({ slug, spaceName, spaces }: DashboardPageProps) {
  const [equipments, setEquipments] = useState<EquipmentRow[]>([])
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  // The task Done opened the intervention form for; null while it is closed.
  const [doneTaskId, setDoneTaskId] = useState<number | null>(null)
  const [sameHoursSavingId, setSameHoursSavingId] = useState<number | null>(null)
  // The rest of Do next unfolded as rows, past the cards.
  const [unfolded, setUnfolded] = useState(false)
  // The task the Set aside form is open on; null while it is closed.
  const [setAsideTarget, setSetAsideTarget] = useState<TaskRow | null>(null)
  const [message, setMessage] = useState<{ text: string; onUndo?: () => void } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state; leaving the page
  // counts too, so a reload still in flight when it goes sets nothing (#214,
  // as on Equipment detail, #196).
  const reloads = useRef(0)

  // A later success leaves a load error in place: kept on purpose (React skill,
  // "A reload shared by the effect and the handlers"); changing it is its own
  // issue.
  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    try {
      const [eqs, ts, invs] = await Promise.all([
        equipmentApi.listEquipments({ slug }, { signal }),
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
        interventionApi.listInterventions({ slug }, { signal }),
      ])
      if (signal?.aborted || call !== reloads.current) return
      setEquipments(eqs.map(toEquipmentRow))
      setTasks(ts.map(toTaskRow))
      setInterventions(invs.map(toInterventionRow))
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setLoadError('Failed to load data')
    }
    setLoaded(true)
  }, [slug])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  async function confirmSameHours(eq: EquipmentRow) {
    if (eq.id == null || sameHoursReading(eq) == null || sameHoursSavingId != null) return
    setSameHoursSavingId(eq.id)
    const failure = await saveSameHours(eq, equipmentApi)
    if (failure === null) await reload()
    else setLoadError(failure)
    setSameHoursSavingId(null)
  }

  // A new log never leaves the reading in doubt: nothing to ask.
  async function onDoneFormSaved() {
    setDoneTaskId(null)
    await reload()
  }

  async function onSetAsideSaved(saved: TaskRow, previous: SetAsideRow | null) {
    setSetAsideTarget(null)
    setActionError(null)
    setMessage({ text: SET_ASIDE_MESSAGE, onUndo: () => { void restoreSetAside(saved, previous) } })
    // The list around the card changes too (the count, the cards after it):
    // reload, as after the page's other saves.
    await reload()
  }

  // Undo of a set-aside change: the values it had before, or brought back
  // when it had none (doc/data-model.md, "Set aside").
  async function restoreSetAside(task: TaskRow, previous: SetAsideRow | null) {
    if (task.id == null) return
    setActionError(null)
    const result = previous == null
      ? await bringBack(task.id, taskApi)
      : await saveSetAside(task.id, setAsideInputOfRow(previous), taskApi)
    if (result.task == null) {
      setActionError(result.failure ?? 'Failed to undo')
      return
    }
    setMessage(null)
    await reload()
  }

  let content: ReactNode
  if (!loaded) content = <p className="page__empty">Loading...</p>
  else if (loadError) content = <div className="flash flash--error">{loadError}</div>
  else {
    // Do next: the overdue tasks not set aside, most urgent first; the first
    // three are cards, the rest unfold as rows (doc/gui/dashboard.md, "Do next").
    const overdue = doNextTasks(tasks)
    const cards = overdue.slice(0, DO_NEXT_CARDS)
    const rest = overdue.slice(DO_NEXT_CARDS)
    // The blocks below hold the due tasks that are not overdue.
    const blocks = dueTaskBlocks(blockTasks(tasks))
    const { stale, fresh } = freshnessBanner(equipments)
    const rowProps = { slug, savingId: sameHoursSavingId, onSameHours: confirmSameHours }
    const equipmentOf = (task: TaskRow) => equipments.find(e => e.id === task.equipmentId)

    // A space with no equipment yet keeps its old empty state until the empty
    // space of #325 slice 5 replaces it; Do next answers once there is one.
    const doNext = equipments.length > 0 && (
      <section className="do-next">
        <div className="do-next__header">
          <div>
            <h2>Do next</h2>
            <p className="do-next__subtitle">To stay on your maintenance programs</p>
          </div>
          <span className="do-next__count">{overdueCountText(overdue.length)}</span>
        </div>
        {overdue.length === 0 ? (
          <p className="do-next__empty">{doNextEmptyText(mayBeOverdue(tasks))}</p>
        ) : (
          <>
            <div className="do-next__grid">
              {cards.map((task, index) => (
                <DoNextCard
                  key={task.id}
                  slug={slug}
                  task={task}
                  equipment={equipmentOf(task)}
                  main={index === 0}
                  onSetAside={setSetAsideTarget}
                />
              ))}
            </div>
            {rest.length > 0 && (
              <button
                type="button"
                className="button button--secondary do-next__more"
                aria-expanded={unfolded}
                onClick={() => setUnfolded(v => !v)}
              >
                {seeMoreText(rest.length, unfolded)}
              </button>
            )}
            {unfolded && rest.length > 0 && (
              <div className="do-next__rows">
                {rest.map(task => (
                  <DoNextRow key={task.id} slug={slug} task={task} equipment={equipmentOf(task)} />
                ))}
              </div>
            )}
          </>
        )}
      </section>
    )

    let dueTasks: ReactNode
    if (blocks.length > 0) {
      dueTasks = (
        <div className="dashboard-tasks">
          {blocks.map(block => (
            <EquipmentBlock key={block.equipmentId} slug={slug} block={block} equipments={equipments} onDone={setDoneTaskId} />
          ))}
        </div>
      )
    } else if (equipments.length === 0) {
      dueTasks = (
        <p className="page__empty">
          You're all caught up. Nothing due right now.<br />
          <a href={spacePath(slug, '/equipments')} className="btn" style={{ marginTop: '12px', display: 'inline-flex' }}>Add your first equipment</a>
        </p>
      )
    } else {
      dueTasks = null
    }

    content = (
      <>
        {doNext}
        {stale.length + fresh.length > 0 && (
          <div className="hours-banner">
            <div className="hours-banner__header">
              <span className="hours-banner__title">Keep your hour meters fresh</span>
            </div>
            <div className="hours-banner__list">
              {stale.map(eq => <BannerRow key={eq.id} eq={eq} {...rowProps} />)}
              {fresh.length > 0 && (
                <details className="hours-banner__fresh">
                  <summary className="hours-banner__summary">{fresh.length} fresh (show/hide)</summary>
                  {fresh.map(eq => <BannerRow key={eq.id} eq={eq} {...rowProps} />)}
                </details>
              )}
            </div>
          </div>
        )}
        {dueTasks}
      </>
    )
  }

  // The switcher in Home's header, where a phone shows it (the top bar carries
  // it from 1024 px up); the plain name shows where there is no switcher.
  const headerSwitcher = spaces !== null && showSwitcher(spaces)
    ? <SpaceSwitcher spaces={spaces} currentSlug={slug} currentPath={spacePath(slug)} />
    : null
  // The space's drawing of the header; none or an unread list gives a plain one.
  const drawing = spaces?.find(s => s.slug === slug)?.drawing
  const headerClasses = ['home-header']
  if (headerSwitcher !== null) headerClasses.push('home-header--switching')
  if (drawing != null && drawing !== 'none') headerClasses.push('home-header--drawn')

  return (
    <>
      {/* Home's header brings its own <header> and <main>: it spans the full
          width and joins the top bar, outside the page column (doc/gui/
          dashboard.md, "Header"; the approved prototype). The space's name
          is the page's h1. */}
      <header className={headerClasses.join(' ')}>
        <div className="home-header__inner">
          <div className="home-header__title">
            {spaceName !== null && <h1 className="home-header__name">{spaceName}</h1>}
            {headerSwitcher}
            <p className="home-header__date">{longDateText(today())}</p>
          </div>
          <HomeDrawing drawing={drawing} />
          {/* On a phone Settings is this gear; from 1024 px up it is a link of the top bar. */}
          <a className="icon-button home-header__gear" href="/settings" aria-label="Settings">
            <Icon name="gear" />
          </a>
        </div>
      </header>
      <main className="app-content">
        <section className="page">
          {actionError && <div className="flash flash--error" role="alert">{actionError}</div>}
          {content}
          {doneTaskId != null && (
            <FullInterventionModal
              slug={slug}
              source={{ done: { taskId: doneTaskId } }}
              equipments={equipments}
              tasks={tasks}
              interventions={interventions}
              onClose={() => setDoneTaskId(null)}
              onSaved={onDoneFormSaved}
            />
          )}
          {setAsideTarget != null && (
            <SetAsideFormModal
              task={setAsideTarget}
              onClose={() => setSetAsideTarget(null)}
              onSaved={onSetAsideSaved}
            />
          )}
          <Message text={message?.text ?? null} onUndo={message?.onUndo} onExpire={() => setMessage(null)} />
        </section>
      </main>
    </>
  )
}

interface DoNextCardProps {
  slug: string
  task: TaskRow
  /** The task's equipment; absent when the list did not give it. */
  equipment: EquipmentRow | undefined
  /** The first card: its Log work is the main button, the others' secondary. */
  main: boolean
  onSetAside: (task: TaskRow) => void
}

/**
 * A card of Do next (doc/gui/dashboard.md, "Do next"): the equipment's
 * picture, the task's name, its equipment and how late it is. The card opens
 * the task page; its buttons are Log work, which opens the Log work screen
 * with this task, and Set aside.
 */
function DoNextCard({ slug, task, equipment, main, onSetAside }: DoNextCardProps) {
  if (task.id == null) return null
  const timing = timingText(task)
  // A photo missing on the server falls back to the emoji, as no photo would.
  const photo = equipment?.photo != null && !equipment.photo.missing ? equipment.photo : null
  return (
    <Card
      href={spacePath(slug, '/tasks/' + task.id)}
      picture={photo != null
        ? <img src={photoThumbnailUrl(photo.url)} alt={equipment?.name ?? ''} />
        : <span className="card__emoji" aria-hidden="true">{shownIcon(equipment?.icon)}</span>}
      title={task.name ?? ''}
      line={<>{equipment?.name ?? ''} · <span className={'text-' + (timing?.color ?? 'muted')}>{timing?.short ?? ''}</span></>}
    >
      <a className={main ? 'button button--main' : 'button button--secondary'} href={logWorkHref(slug, { taskId: task.id, equipmentId: null })}>
        Log work
      </a>
      <button type="button" className="button button--secondary" onClick={() => onSetAside(task)}>
        Set aside
      </button>
    </Card>
  )
}

interface DoNextRowProps {
  slug: string
  task: TaskRow
  /** The task's equipment; absent when the list did not give it. */
  equipment: EquipmentRow | undefined
}

/** A row of the unfolded rest of Do next: the task, its equipment, how late it is. */
function DoNextRow({ slug, task, equipment }: DoNextRowProps) {
  if (task.id == null) return null
  const timing = timingText(task)
  const photo = equipment?.photo != null && !equipment.photo.missing ? equipment.photo : null
  return (
    <ListRow
      href={spacePath(slug, '/tasks/' + task.id)}
      thumbnail={photo != null
        ? <img src={photoThumbnailUrl(photo.url)} alt={equipment?.name ?? ''} />
        : <span className="list-row__emoji" aria-hidden="true">{shownIcon(equipment?.icon)}</span>}
      title={task.name ?? ''}
      subtitle={equipment?.name ?? ''}
      value={<span className={'text-' + (timing?.color ?? 'muted')}>{timing?.short ?? ''}</span>}
    />
  )
}

interface BannerRowProps {
  slug: string
  eq: EquipmentRow
  /** The equipment whose "Same hours" is saving, if any. */
  savingId: number | null
  onSameHours: (eq: EquipmentRow) => void
}

/** One equipment of the freshness banner, stale or fresh, or with no reading yet: Incomplete, with Enter reading alone. */
function BannerRow({ slug, eq, savingId, onSameHours }: BannerRowProps) {
  const hoursHref = spacePath(slug, '/equipments/' + eq.id + '/edit/hours')
  if (lacksReading(eq)) {
    const badge = statusBadge('incomplete')
    return (
      <div className="hours-banner__row hours-banner__row--no-reading">
        <a href={spacePath(slug, '/equipments/' + eq.id)} className="hours-banner__eq-name">{eq.name}</a>
        <span className={badge.className}>{badge.label}</span>
        <span className="no-reading">{NO_READING_TEXT}</span>
        <a href={hoursHref} className="btn btn--small">Enter reading</a>
      </div>
    )
  }
  const classes = bannerRowClasses(eq)
  const saving = savingId === eq.id
  return (
    <div className={classes.row}>
      <a href={spacePath(slug, '/equipments/' + eq.id)} className="hours-banner__eq-name">{eq.name}</a>
      <span className="hours-banner__hours">{formatHours(eq.hours)}</span>
      <span className={classes.updated}>updated {relativeTime(eq.hoursUpdatedAt)}</span>
      {/* No reading yet: nothing to confirm, so only Update is offered. */}
      {sameHoursReading(eq) != null && (
        <button className="btn btn--small btn--ghost" onClick={() => onSameHours(eq)} disabled={saving}>{saving ? '...' : 'Same hours'}</button>
      )}
      <a href={hoursHref} className="btn btn--small">Update</a>
    </div>
  )
}

interface EquipmentBlockProps {
  slug: string
  block: DueTaskBlock<TaskRow>
  equipments: EquipmentRow[]
  onDone: (taskId: number) => void
}

/** An equipment's due tasks that are not overdue, most urgent first, each with Log work. */
function EquipmentBlock({ slug, block, equipments, onDone }: EquipmentBlockProps) {
  const eq = equipments.find(e => e.id === block.equipmentId)
  if (!eq) {
    console.warn(`DashboardPage: tasks reference unknown equipment ${block.equipmentId}`)
    return null
  }
  return (
    <div className="equipment-block">
      <div className="equipment-block__header">
        <a href={spacePath(slug, '/equipments/' + block.equipmentId)} className="equipment-block__name"><EquipmentAvatar icon={eq.icon} /><span>{eq.name}</span></a>
        {eq.tracksHours && <span className="equipment-block__hours">{formatHours(eq.hours)}</span>}
      </div>
      <div className="task-list-compact">
        {block.tasks.map(t => {
          const line = dueLine(t)
          return (
            <div key={t.id} className="task-row">
              <div className="task-row__info">
                <p className="task-row__name">{t.name}</p>
                <p className="task-row__meta"><span className={line.className}>{line.text}</span></p>
              </div>
              <div className="task-row__actions">
                <button className="btn btn--small" onClick={() => { if (t.id != null) onDone(t.id) }}>Log work</button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
