import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Space } from '@generated/api/models/Space'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { Card } from '@/components/Card'
import { EquipmentAvatar } from '@/components/EquipmentAvatar'
import { FullInterventionModal } from '@/components/FullInterventionModal'
import { GiveDatesModal } from '@/components/GiveDatesModal'
import { HomeDrawing } from '@/components/HomeDrawing'
import { Icon } from '@/components/icons'
import { ListRow } from '@/components/ListRow'
import { Message } from '@/components/Message'
import { SetAsideFormModal } from '@/components/SetAsideFormModal'
import { SpaceSwitcher } from '@/components/SpaceSwitcher'
import { apiToday, longDateText, today } from '@/lib/calendar-date'
import { comingUpLineLabel, comingUpTimeline, namedAxisMonths, textSideOf } from '@/lib/comingUp'
import type { ComingUp, ComingUpAxis, ComingUpLine, ComingUpPeriod, ComingUpTask } from '@/lib/comingUp'
import {
  COMING_UP_PERIODS, readComingUpPeriod, readShowLate, showLateOrDefault, writeComingUpPeriod, writeShowLate,
} from '@/lib/comingUpPrefs'
import { blockTasks, dueLine, dueTaskBlocks } from '@/lib/dashboard'
import type { DueTaskBlock } from '@/lib/dashboard'
import { DO_NEXT_CARDS, doNextEmptyText, doNextTasks, mayBeOverdue, overdueCountText, seeMoreText } from '@/lib/doNext'
import { shownIcon } from '@/lib/equipmentForm'
import { giveDatesButtonLabel, giveDatesMessage } from '@/lib/giveDates'
import { formatHours } from '@/lib/format'
import {
  READ_METERS_HINT, READ_METERS_TITLE, canSaveReadMeters, hourMetersDue, hourMetersText, hourMetersTitle,
  meterFieldLabel, meterMin, newReadMetersForm, readMetersButtonLabel, readMetersMessage, saveReadMeters,
} from '@/lib/hourMeters'
import type { ReadMetersApi, ReadMetersFailure, ReadMetersValues } from '@/lib/hourMeters'
import { logWorkHref } from '@/lib/logWorkStep1'
import { MAY_BE_OVERDUE_LINKS, mayBeOverdueMissingText, mayBeOverdueTasks, mayBeOverdueTitle } from '@/lib/mayBeOverdue'
import { photoThumbnailUrl } from '@/lib/photos'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, SetAsideRow, TaskRow } from '@/lib/rows'
import { SET_ASIDE_MESSAGE, bringBack, saveSetAside, setAsideInputOfRow } from '@/lib/setAside'
import { spacePath } from '@/lib/spaceAddress'
import { showSwitcher } from '@/lib/spaces'
import { timingText } from '@/lib/timingText'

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
 * three as cards, the rest unfolded as rows), then the Tasks that may be
 * overdue block and the Hour meters block, each with one form for all of
 * what it holds, then the Coming up timeline, then the due tasks that are
 * not overdue, grouped by equipment (doc/gui/dashboard.md).
 */
export function DashboardPage({ slug, spaceName, spaces }: DashboardPageProps) {
  const [equipments, setEquipments] = useState<EquipmentRow[]>([])
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  // The task Done opened the intervention form for; null while it is closed.
  const [doneTaskId, setDoneTaskId] = useState<number | null>(null)
  // The rest of Do next unfolded as rows, past the cards.
  const [unfolded, setUnfolded] = useState(false)
  // The task the Set aside form is open on; null while it is closed.
  const [setAsideTarget, setSetAsideTarget] = useState<TaskRow | null>(null)
  // The Give the missing dates form, opened from the Tasks that may be overdue block.
  const [givingDates, setGivingDates] = useState(false)
  // The Read the hour meters form, opened from the Hour meters block.
  const [readingMeters, setReadingMeters] = useState(false)
  // Coming up's choices, remembered per browser (doc/gui/dashboard.md, "Coming up").
  const [comingUpPeriod, setComingUpPeriod] = useState<ComingUpPeriod>(() => readComingUpPeriod())
  const [showLateKept, setShowLateKept] = useState<boolean | null>(() => readShowLate())
  // A phone starts with the late tasks hidden, a computer with them shown.
  const [isPhone] = useState(() => window.matchMedia('(max-width: 899px)').matches)
  const showLate = showLateOrDefault(showLateKept, isPhone)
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

  // The Tasks that may be overdue block's tasks and the Hour meters block's
  // equipments, each with one form for all of what it holds
  // (doc/gui/dashboard.md, "Tasks that may be overdue" and "Hour meters").
  const incomplete = mayBeOverdueTasks(tasks)
  const meters = hourMetersDue(equipments, tasks)

  // Coming up's choices live outside React too: the handler that sets the
  // state writes them, as chooseTheme does (React skill, "Event handlers").
  function chooseComingUpPeriod(next: ComingUpPeriod) {
    setComingUpPeriod(next)
    writeComingUpPeriod(next)
  }

  function toggleShowLate() {
    const next = !showLate
    setShowLateKept(next)
    writeShowLate(next)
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

    // The Tasks that may be overdue block: an orange block with a warning
    // sign, the first two tasks as links with their equipment, the rest
    // counting as "and N more", then what is missing over all of them, and
    // one button that opens one form for all of them (doc/gui/dashboard.md,
    // "Tasks that may be overdue").
    const named = incomplete.slice(0, MAY_BE_OVERDUE_LINKS)
    const more = incomplete.length - named.length
    const links: ReactNode[] = []
    named.forEach((task, index) => {
      if (index > 0) links.push(index === named.length - 1 && more === 0 ? ' and ' : ', ')
      links.push(
        <a key={task.id ?? task.name} href={spacePath(slug, '/tasks/' + task.id)}>{task.name}</a>,
        ` (${equipmentOf(task)?.name ?? ''})`,
      )
    })
    if (more > 0) links.push(` and ${more} more`)
    const mayBeOverdueBlock = incomplete.length > 0 && (
      <section className="may-be-overdue">
        <Icon name="warn" />
        <div className="may-be-overdue__text">
          <h2>{mayBeOverdueTitle(incomplete.length)}</h2>
          <p>{links}{'. ' + mayBeOverdueMissingText(incomplete)}</p>
        </div>
        <button type="button" className="btn btn--accent" onClick={() => setGivingDates(true)}>
          {giveDatesButtonLabel(incomplete)}
        </button>
      </section>
    )

    // The Hour meters block: one quiet block whatever the number of meters
    // due for a reading, each with the age of its reading, and one button
    // that opens one form for all of them (doc/gui/dashboard.md, "Hour meters").
    const hourMetersBlock = meters.length > 0 && (
      <section className="hour-meters">
        <div className="hour-meters__text">
          <h2>{hourMetersTitle(meters)}</h2>
          <p>{hourMetersText(meters)}</p>
        </div>
        <button type="button" className="btn" onClick={() => setReadingMeters(true)}>
          {readMetersButtonLabel(meters.length)}
        </button>
      </section>
    )

    // Coming up: the timeline of the next due dates over every equipment
    // (doc/gui/dashboard.md, "Coming up"). The section stays out while the
    // space has no task; the empty space's own line comes with #325 slice 5.
    const comingUpTasks: ComingUpTask[] = tasks.map(task => ({
      ...task,
      equipmentName: equipments.find(e => e.id === task.equipmentId)?.name ?? '',
    }))
    const timeline = comingUpTimeline(comingUpTasks, { period: comingUpPeriod, today: today(), showLate })
    const comingUpBlock = tasks.length > 0 && (
      <ComingUpSection
        slug={slug}
        timeline={timeline}
        period={comingUpPeriod}
        showLate={showLate}
        isPhone={isPhone}
        onChoosePeriod={chooseComingUpPeriod}
        onToggleLate={toggleShowLate}
      />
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
        {mayBeOverdueBlock}
        {hourMetersBlock}
        {comingUpBlock}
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
          {givingDates && (
            <GiveDatesModal
              slug={slug}
              tasks={incomplete}
              equipments={equipments}
              onClose={() => setGivingDates(false)}
              onSaved={async saved => {
                setGivingDates(false)
                setMessage({ text: giveDatesMessage(saved) })
                await reload()
              }}
            />
          )}
          {readingMeters && (
            <ReadMetersModal
              equipments={meters}
              onClose={() => setReadingMeters(false)}
              onSaved={async saved => {
                setReadingMeters(false)
                setMessage({ text: readMetersMessage(saved) })
                await reload()
              }}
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

interface ComingUpSectionProps {
  slug: string
  timeline: ComingUp
  period: ComingUpPeriod
  showLate: boolean
  /** A phone names fewer months and starts with the late tasks hidden. */
  isPhone: boolean
  onChoosePeriod: (period: ComingUpPeriod) => void
  onToggleLate: () => void
}

/**
 * Home's Coming up timeline (doc/gui/dashboard.md, "Coming up"): the period
 * and late-task choices, the lines by date with their dots and the late bars
 * on the axis, the hour-meter lines under it, and a list of the same lines
 * for screen readers. Every position comes from the lib; the section renders
 * it and decides no date itself. The visual timeline is hidden from screen
 * readers, which get the list instead; its rows stay clickable for a mouse
 * but out of the tab order, which the list's links keep.
 */
function ComingUpSection({ slug, timeline, period, showLate, isPhone, onChoosePeriod, onToggleLate }: ComingUpSectionProps) {
  const { lines, hoursLines, axis } = timeline
  const named = namedAxisMonths(axis.months, isPhone)
  const pct = (fraction: number) => `${fraction * 100}%`
  return (
    <section className="coming-up">
      <div className="coming-up__header">
        <h2>Coming up</h2>
        <div className="coming-up__choices">
          {/* The label reads "Late tasks" on a phone, "Show late tasks" elsewhere. */}
          <label className="coming-up__late">
            <input type="checkbox" checked={showLate} onChange={onToggleLate} />
            <span className="coming-up__late-wide">Show late tasks</span>
            <span className="coming-up__late-phone">Late tasks</span>
          </label>
          <div className="coming-up__periods" role="group" aria-label="How far ahead">
            {COMING_UP_PERIODS.map(option => (
              <button
                key={option.value}
                type="button"
                className="coming-up__period"
                aria-pressed={period === option.value}
                onClick={() => onChoosePeriod(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {lines.length === 0 ? (
        <p className="coming-up__empty">Nothing in this period.</p>
      ) : (
        <>
          <div className="coming-up__timeline" aria-hidden="true">
            <div className="coming-up__axis">
              {named.map(month => (
                <span key={month.label + month.position} className="coming-up__month" style={{ left: pct(month.position) }}>
                  {month.label}
                </span>
              ))}
            </div>
            {lines.map(line => (
              <ComingUpRow key={line.id} slug={slug} line={line} axis={axis} />
            ))}
          </div>
          <ul className="visually-hidden coming-up__sr">
            {lines.map(line => (
              <li key={line.id}>
                <a href={spacePath(slug, '/tasks/' + line.id)}>{comingUpLineLabel(line)}</a>
              </li>
            ))}
          </ul>
        </>
      )}
      {hoursLines.map(line => (
        <a key={line.id} className={'coming-up__hours text-' + line.color} href={spacePath(slug, '/tasks/' + line.id)}>
          {line.text}
        </a>
      ))}
    </section>
  )
}

interface ComingUpRowProps {
  slug: string
  line: ComingUpLine
  axis: ComingUpAxis
}

/** A line of the visual timeline: the task and its equipment, then the track with its grid, its bar or dot, and its text. */
function ComingUpRow({ slug, line, axis }: ComingUpRowProps) {
  const pct = (fraction: number) => `${fraction * 100}%`
  // Near the right edge the text sits left of its mark, so it is never cut.
  const textStyle = textSideOf(line.textAt) === 'left'
    ? { right: pct(1 - line.textAt), marginRight: 13 }
    : { left: pct(line.textAt), marginLeft: 13 }
  return (
    <a className="coming-up__row" href={spacePath(slug, '/tasks/' + line.id)} tabIndex={-1}>
      <span className="coming-up__name">{line.name} <span className="coming-up__equipment">{line.equipmentName}</span></span>
      <span className="coming-up__track">
        {axis.months.slice(1).map(month => (
          <span key={month.label + month.position} className="coming-up__gridline" style={{ left: pct(month.position) }} />
        ))}
        <span className="coming-up__gridline coming-up__gridline--today" style={{ left: pct(axis.today) }} />
        {line.bar != null && (
          <span className="coming-up__bar" style={{ left: pct(line.bar.from), width: pct(line.bar.to - line.bar.from) }} />
        )}
        {line.dot != null && (
          <span
            className={
              'coming-up__dot' +
              (line.kind === 'return' ? ' coming-up__dot--hollow' : '') +
              (line.kind === 'late-dot' ? ' coming-up__dot--late' : '')
            }
            style={{ left: pct(line.dot) }}
          />
        )}
        <span className={'coming-up__text text-' + line.color} style={textStyle}>
          {line.text}
        </span>
      </span>
    </a>
  )
}

const readMetersApi: ReadMetersApi = {
  updateEquipmentHours: req => equipmentApi.updateEquipmentHours(req),
}
/**
 * The form's values kept to what a refused save left: the readings that
 * saved are cleared, so a second Save does not save them again.
 */
function keepOnlyFailedReadings(form: ReadMetersValues, failures: ReadMetersFailure[]): ReadMetersValues {
  const failed = new Set(failures.map(f => f.equipmentId))
  return { readings: Object.fromEntries(Object.entries(form.readings).filter(([id]) => failed.has(Number(id)))) }
}

interface ReadMetersModalProps {
  /** The hour meters due for a reading: one field each. */
  equipments: EquipmentRow[]
  onClose: () => void
  /**
   * Called once every given reading is saved, with how many readings were
   * saved over the form's saves: the page closes the form, shows the message
   * and reloads.
   */
  onSaved: (saved: number) => void | Promise<void>
}

/**
 * The Read the hour meters form (doc/gui/dashboard.md, "Hour meters"): one
 * form for every meter it is opened with, each reading saved on its own,
 * prefilled with the current reading and empty where there is none yet. Its
 * state is its own, dropped when it closes. A refused reading keeps the form
 * open with the server's reason beside its field, and the others are saved.
 */
function ReadMetersModal({ equipments, onClose, onSaved }: ReadMetersModalProps) {
  const [form, setForm] = useState<ReadMetersValues>(() => newReadMetersForm(equipments))
  const [saving, setSaving] = useState(false)
  const [failures, setFailures] = useState<ReadMetersFailure[]>([])
  // How many readings were saved over the form's saves.
  const [savedCount, setSavedCount] = useState(0)

  const setReading = (equipmentId: number, value: string) =>
    setForm(f => ({ readings: { ...f.readings, [equipmentId]: value } }))

  async function onSave() {
    if (saving || !canSaveReadMeters(form, equipments)) return
    setSaving(true)
    const result = await saveReadMeters(form, equipments, readMetersApi)
    const total = savedCount + result.saved
    if (result.failures.length === 0) {
      await onSaved(total)
      return
    }
    setSavedCount(total)
    setFailures(result.failures)
    setForm(f => keepOnlyFailedReadings(f, result.failures))
    setSaving(false)
  }

  return (
    <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={READ_METERS_TITLE}>
        <h2 className="modal__title">{READ_METERS_TITLE}</h2>
        <p className="form-field__hint">{READ_METERS_HINT}</p>
        {equipments.map(eq => {
          if (eq.id == null) return null
          const equipmentId = eq.id
          const failure = failures.find(f => f.equipmentId === equipmentId)?.reason
          return (
            <div className="form-field" key={equipmentId}>
              <label className="form-field__label" htmlFor={`reading-${equipmentId}`}>{meterFieldLabel(eq)}</label>
              <input
                id={`reading-${equipmentId}`}
                type="number"
                min={meterMin(eq)}
                step="any"
                value={form.readings[equipmentId] ?? ''}
                onChange={e => setReading(equipmentId, e.target.value)}
              />
              {failure && <div className="flash flash--error">{failure}</div>}
            </div>
          )
        })}
        <div className="modal__actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn--accent" onClick={onSave} disabled={saving || !canSaveReadMeters(form, equipments)}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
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
