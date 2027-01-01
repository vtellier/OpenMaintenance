import { i18n } from '@lingui/core'
import { Plural, Trans } from '@lingui/react/macro'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Space } from '@generated/api/models/Space'
import { EquipmentApi, TaskApi } from '@generated/api'
import { apiConfig, saveStepConfig } from '@/api/config'
import { Card } from '@/components/Card'
import { EquipmentCard } from '@/components/EquipmentCard'
import { FormDialog } from '@/components/FormDialog'
import { ReadingNote } from '@/components/ReadingNote'
import { GiveDatesModal } from '@/components/GiveDatesModal'
import { HomeDrawing } from '@/components/HomeDrawing'
import { Icon } from '@/components/icons'
import { ListRow } from '@/components/ListRow'
import { LoadFailed } from '@/components/LoadFailed'
import { Message } from '@/components/Message'
import { SetAsideFormModal } from '@/components/SetAsideFormModal'
import { SpaceSwitcher } from '@/components/SpaceSwitcher'
import { Tour } from '@/components/Tour'
import { apiToday, today, toApiDate } from '@/lib/calendar-date'
import { formatLongDate, formatNumber } from '@/lib/locale'
import { comingUpLineLabel, comingUpTimeline, namedAxisMonths, textSideOf } from '@/lib/comingUp'
import type { ComingUp, ComingUpAxis, ComingUpLine, ComingUpPeriod, ComingUpTask } from '@/lib/comingUp'
import {
  COMING_UP_PERIODS, readComingUpPeriod, readShowLate, showLateOrDefault, writeComingUpPeriod, writeShowLate,
} from '@/lib/comingUpPrefs'
import { DO_NEXT_CARDS, doNextEmptyCounts, doNextEmptyMessages, doNextTasks, overdueCountText, seeMoreText } from '@/lib/doNext'
import {
  emptyCantDoYetText, emptyComingUpText, emptyDoNextText, emptyEquipmentText, emptySpaceAdd, isEmptySpace,
} from '@/lib/emptySpace'
import { equipmentThumbnail } from '@/lib/equipmentDetail'
import { shownIcon } from '@/lib/equipmentForm'
import { tasksByEquipment } from '@/lib/equipmentCard'
import { giveDatesButtonLabel, giveDatesMessage } from '@/lib/giveDates'
import {
  HOME_EQUIPMENT_CARDS_COMPUTER, HOME_EQUIPMENT_CARDS_PHONE, homeEquipmentCards, seeAllText,
} from '@/lib/homeEquipment'
import { HOUR_METER_ROWS_SHOWN, hourMeterRows, hourMetersSeeMoreText, reminderLineText, sectionMeterEquipments } from '@/lib/hourMeterRows'
import type { HourMeterRow } from '@/lib/hourMeterRows'
import {
  canSaveReadMeters, hourMetersDue, meterFieldLabel, meterMin, newReadMetersForm, newlyOverdueByHoursCount,
  readMetersButtonLabel, readMetersFieldsOf, readMetersHint, readMetersMessage, readMetersTitle, saveReadMeters, withMeterReadings,
} from '@/lib/hourMeters'
import type { ReadMetersApi, ReadMetersFailure, ReadMetersValues } from '@/lib/hourMeters'
import { keepOnlyFailed } from '@/lib/keepOnlyFailed'
import { logWorkHref } from '@/lib/logWorkStep1'
import { MAY_BE_OVERDUE_LINKS, mayBeOverdueMissingText, mayBeOverdueTasks, mayBeOverdueTitle } from '@/lib/mayBeOverdue'
import { changedNotes, checkReadings, withReadings } from '@/lib/readingChanged'
import type { ReadingNow } from '@/lib/readingChanged'
import { toEquipmentRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, SetAsideRow, TaskRow } from '@/lib/rows'
import {
  bringBack, cantDoYetSubtitle, cantDoYetTiles, cantDoYetTitle, saveSetAside, setAsideInputOfRow, setAsideMessage,
} from '@/lib/setAside'
import { spacePath } from '@/lib/spaceAddress'
import { showSwitcher } from '@/lib/spaces'
import { timingText } from '@/lib/timingText'
import { TOUR_TARGET, tourSeen, writeTourSeen } from '@/lib/tour'

const equipmentApi = new EquipmentApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
// The read before a reading is saved is a step of it: a 401 fails it instead of leaving the page.
const stepEquipmentApi = new EquipmentApi(saveStepConfig)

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
 * what it holds, then the Coming up timeline, then Can't do yet (one tile per
 * reason that has tasks) and Equipment (the in-service equipments worst
 * status first, as cards). A space with no equipment yet or no task yet is
 * the empty space: the four sections stay, each with one line (doc/gui/
 * dashboard.md).
 */
export function DashboardPage({ slug, spaceName, spaces }: DashboardPageProps) {
  const [equipments, setEquipments] = useState<EquipmentRow[]>([])
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  // The rest of Do next unfolded as rows, past the cards.
  const [unfolded, setUnfolded] = useState(false)
  // The rest of the Hour meters block unfolded, past the first three rows.
  const [metersUnfolded, setMetersUnfolded] = useState(false)
  // The task the Set aside form is open on; null while it is closed.
  const [setAsideTarget, setSetAsideTarget] = useState<TaskRow | null>(null)
  // The Give the missing dates form, opened from the Tasks that may be overdue block.
  const [givingDates, setGivingDates] = useState(false)
  // The Read the hour meters form, opened from the Hour meters block, with
  // the equipments it holds: those due for a reading, or every equipment of
  // the section from Update; null while it is closed.
  const [readingMeters, setReadingMeters] = useState<EquipmentRow[] | null>(null)
  // Coming up's choices, remembered per browser (doc/gui/dashboard.md, "Coming up").
  const [comingUpPeriod, setComingUpPeriod] = useState<ComingUpPeriod>(() => readComingUpPeriod())
  const [showLateKept, setShowLateKept] = useState<boolean | null>(() => readShowLate())
  // A phone starts with the late tasks hidden, a computer with them shown;
  // the phone is the narrow side of the one 1024 px breakpoint (doc/gui/
  // design.md, "Layout").
  const [isPhone] = useState(() => window.matchMedia('(max-width: 1023px)').matches)
  const showLate = showLateOrDefault(showLateKept, isPhone)
  const [message, setMessage] = useState<{ text: string; onUndo?: () => void } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  // The tour of Home, open over the real screen (doc/gui/dashboard.md, "Tour").
  const [tourOpen, setTourOpen] = useState(false)
  // Whether the address asked for the tour (Settings → Show the tour), and
  // whether the tour has started on this page load.
  const tourAsked = useRef(false)
  const tourStarted = useRef(false)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state; leaving the page
  // counts too, so a reload still in flight when it goes sets nothing (#214,
  // as on Equipment detail, #196).
  const reloads = useRef(0)

  // A later success clears the load error, as on the past-work page (#324):
  // Try again reloads, and what it loads replaces the error. The reload
  // resolves to the tasks it loaded (null on failure), for the handlers that
  // need the fresh data; an overtaken one still resolves to what it loaded.
  const reload = useCallback(async (signal?: AbortSignal): Promise<TaskRow[] | null> => {
    const call = ++reloads.current
    try {
      const [eqs, ts] = await Promise.all([
        equipmentApi.listEquipments({ slug }, { signal }),
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
      ])
      const rows = ts.map(toTaskRow)
      if (signal?.aborted || call !== reloads.current) return rows
      setEquipments(eqs.map(toEquipmentRow))
      setTasks(rows)
      setLoadError(null)
      setLoaded(true)
      return rows
    } catch {
      if (signal?.aborted || call !== reloads.current) return null
      setLoadError(i18n._('Failed to load data'))
      setLoaded(true)
      return null
    }
  }, [slug])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  // The tour opens on the first Home visit of a browser, and when the address
  // asks for it (Settings → Show the tour), once the screen is loaded. It
  // never opens over another dialog (doc/gui/dashboard.md, "Tour").
  useEffect(() => {
    if (!loaded || loadError !== null || tourStarted.current) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('tour') === '1') {
      // The ask is consumed here, so a reload does not play the tour again.
      tourAsked.current = true
      params.delete('tour')
      const rest = params.toString()
      window.history.replaceState(null, '', window.location.pathname + (rest === '' ? '' : `?${rest}`) + window.location.hash)
    }
    if (!tourAsked.current && tourSeen()) return
    if (setAsideTarget !== null || givingDates || readingMeters !== null) return
    // Nor over any other dialog — the switcher's New space one, which the
    // page's own state does not know about (doc/gui/dashboard.md, "Tour").
    // A tour held back this way plays on the next Home visit: nothing marks
    // it as seen here.
    if (document.querySelector('[role="dialog"]') !== null) return
    tourStarted.current = true
    setTourOpen(true)
  }, [loaded, loadError, setAsideTarget, givingDates, readingMeters])

  // Ending or skipping marks the tour as seen (doc/gui/dashboard.md, "Tour").
  const closeTour = useCallback(() => {
    writeTourSeen()
    setTourOpen(false)
  }, [])

  async function onSetAsideSaved(saved: TaskRow, previous: SetAsideRow | null) {
    setSetAsideTarget(null)
    setActionError(null)
    setMessage({ text: setAsideMessage(), onUndo: () => { void restoreSetAside(saved, previous) } })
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
      setActionError(result.failure ?? i18n._('Failed to undo'))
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
  if (!loaded) content = <p className="page__empty">{i18n._('Loading...')}</p>
  else if (loadError) content = <LoadFailed message={loadError} onRetry={() => reload()} />
  else {
    // Do next: the overdue tasks not set aside, most urgent first; the first
    // three are cards, the rest unfold as rows (doc/gui/dashboard.md, "Do next").
    const overdue = doNextTasks(tasks)
    const cards = overdue.slice(0, DO_NEXT_CARDS)
    const rest = overdue.slice(DO_NEXT_CARDS)
    const equipmentOf = (task: TaskRow) => equipments.find(e => e.id === task.equipmentId)

    // The empty space: no equipment yet, or no task yet. The four sections
    // stay, each with one line that says what will be there (doc/gui/
    // dashboard.md, "Empty space").
    const empty = isEmptySpace(equipments, tasks)
    const add = emptySpaceAdd(slug, equipments)

    const doNext = empty ? (
      <section className="do-next" data-tour={TOUR_TARGET.doNext}>
        <div className="do-next__header">
          <div>
            <h2><Trans>Do next</Trans></h2>
          </div>
        </div>
        <p className="do-next__empty">{emptyDoNextText()}</p>
        <a className="button button--secondary do-next__add" href={add.href}>
          {add.label}
        </a>
      </section>
    ) : (
      <section className="do-next" data-tour={TOUR_TARGET.doNext}>
        <div className="do-next__header">
          <div>
            <h2><Trans>Do next</Trans></h2>
            <p className="do-next__subtitle"><Trans>To stay on your maintenance programs</Trans></p>
          </div>
          <span className="do-next__count">{overdueCountText(overdue.length)}</span>
        </div>
        {overdue.length === 0 ? (
          <DoNextEmpty slug={slug} tasks={tasks} />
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
    const mayBeOverdueBlock = incomplete.length > 0 && (
      <section className="may-be-overdue">
        <Icon name="warn" />
        <div className="may-be-overdue__text">
          <h2>{mayBeOverdueTitle(incomplete.length)}</h2>
          <p>
            <MayBeOverdueNames slug={slug} tasks={incomplete} equipments={equipments} />
            {' '}{mayBeOverdueMissingText(incomplete)}
          </p>
        </div>
        <button type="button" className="button button--dark" onClick={() => setGivingDates(true)}>
          {giveDatesButtonLabel(incomplete)}
        </button>
      </section>
    )

    // The Hour meters block: every equipment in service that tracks hours,
    // the fewest hours left first, each with its reading and the bar of its
    // next work (doc/gui/dashboard.md, "Hour meters"). The first three rows
    // show, and "See N more" unfolds the others. The reminder line at the
    // top names the meters due for a reading, with the button that opens the
    // form for all of them; when none is due, the line goes away and Update
    // beside the title opens the same form for every equipment of the section.
    const meterRows = hourMeterRows(equipments, tasks)
    const shownMeterRows = metersUnfolded ? meterRows : meterRows.slice(0, HOUR_METER_ROWS_SHOWN)
    const hourMetersBlock = meterRows.length > 0 && (
      <section className="hour-meters">
        <div className="hour-meters__header">
          <h2 className="hour-meters__title"><Trans>Hour meters</Trans></h2>
          {meters.length === 0 && (
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setReadingMeters(sectionMeterEquipments(equipments, meterRows))}
            >
              <Trans id="Update">Update</Trans>
            </button>
          )}
        </div>
        {meters.length > 0 && (
          <div className="hour-meters__reminder">
            <p className="hour-meters__reminder-text">{reminderLineText(meters, meterRows)}</p>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setReadingMeters(meters)}
            >
              {readMetersButtonLabel(meters.length)}
            </button>
          </div>
        )}
        <ul className="hour-meters__rows">
          {shownMeterRows.map(row => (
            <HourMeterRowView
              key={row.equipmentId}
              slug={slug}
              row={row}
              equipment={equipments.find(e => e.id === row.equipmentId)}
            />
          ))}
        </ul>
        {meterRows.length > HOUR_METER_ROWS_SHOWN && (
          <button
            type="button"
            className="button button--secondary hour-meters__more"
            aria-expanded={metersUnfolded}
            onClick={() => setMetersUnfolded(v => !v)}
          >
            {hourMetersSeeMoreText(meterRows.length - HOUR_METER_ROWS_SHOWN, metersUnfolded)}
          </button>
        )}
      </section>
    )

    // Coming up: the timeline of the next due dates over every equipment
    // (doc/gui/dashboard.md, "Coming up"); in the empty space, its own line.
    const comingUpTasks: ComingUpTask[] = tasks.map(task => ({
      ...task,
      equipmentName: equipments.find(e => e.id === task.equipmentId)?.name ?? '',
    }))
    const timeline = comingUpTimeline(comingUpTasks, { period: comingUpPeriod, today: today(), showLate, unfolded })
    const comingUpBlock = empty ? (
      <section className="coming-up" data-tour={TOUR_TARGET.comingUp}>
        <h2><Trans>Coming up</Trans></h2>
        <p className="coming-up__empty">{emptyComingUpText()}</p>
      </section>
    ) : (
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

    // Can't do yet: one tile per reason that has tasks, each opening the
    // Can't do yet page (doc/gui/dashboard.md, "Can't do yet"); in the empty
    // space, its own line.
    const tiles = cantDoYetTiles(tasks)
    const cantDoYetBlock = empty ? (
      <section className="cant-do-yet">
        <h2>{cantDoYetTitle()}</h2>
        <p className="cant-do-yet__empty">{emptyCantDoYetText()}</p>
      </section>
    ) : tiles.length > 0 ? (
      <section className="cant-do-yet">
        <div className="cant-do-yet__header">
          <h2>{cantDoYetTitle()}</h2>
          <p className="cant-do-yet__subtitle">{cantDoYetSubtitle()}</p>
        </div>
        <div className="tiles">
          {tiles.map(tile => {
            const amount = formatNumber(tile.count)
            const [before, ...after] = tile.text.split(amount)
            return (
              <a key={tile.reason} className={'tile tile--' + tile.reason} href={spacePath(slug, '/set-aside')}>
                {before}<b>{amount}</b>{after.join(amount)}
              </a>
            )
          })}
        </div>
      </section>
    ) : null

    // Equipment: the in-service equipments worst status first, then by name,
    // as cards, under a See all link (doc/gui/dashboard.md, "Equipment");
    // in the empty space, its own line.
    const tasksOf = tasksByEquipment(tasks)
    const equipmentCards = homeEquipmentCards(
      equipments, tasks, isPhone ? HOME_EQUIPMENT_CARDS_PHONE : HOME_EQUIPMENT_CARDS_COMPUTER,
    )
    const equipmentBlock = empty ? (
      <section className="home-equipment">
        <h2><Trans id="equipment.list">Equipment</Trans></h2>
        <p className="home-equipment__empty">{emptyEquipmentText()}</p>
      </section>
    ) : equipmentCards.length > 0 ? (
      <section className="home-equipment">
        <div className="home-equipment__header">
          <h2><Trans id="equipment.list">Equipment</Trans></h2>
          <a className="home-equipment__all" href={spacePath(slug, '/equipments')}>
            {seeAllText(equipments)}
          </a>
        </div>
        <div className="equipment-grid">
          {equipmentCards.map(eq => (
            <EquipmentCard key={eq.id} slug={slug} eq={eq} tasks={tasksOf[eq.id ?? 0] ?? []} />
          ))}
        </div>
      </section>
    ) : null

    content = (
      <>
        {doNext}
        {mayBeOverdueBlock}
        {hourMetersBlock}
        {comingUpBlock}
        {cantDoYetBlock}
        {equipmentBlock}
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
            <p className="home-header__date">{formatLongDate(toApiDate(today()))}</p>
          </div>
          <HomeDrawing drawing={drawing} />
          {/* On a phone Settings is this gear; from 1024 px up it is a link of the top bar. */}
          <a className="icon-button home-header__gear" href="/settings" aria-label={i18n._('Settings')}>
            <Icon name="gear" />
          </a>
        </div>
      </header>
      <main className="app-content">
        <section className="page">
          {actionError && <div className="flash flash--error" role="alert">{actionError}</div>}
          {content}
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
          {readingMeters !== null && (
            <ReadMetersModal
              equipments={readingMeters}
              onClose={() => setReadingMeters(null)}
              onSaved={async saved => {
                setReadingMeters(null)
                // How many tasks the new readings made overdue — in Do next
                // since the form opened, compared by task id (doc/gui/
                // dashboard.md, "Hour meters").
                const fresh = await reload()
                const more = fresh == null ? 0 : newlyOverdueByHoursCount(tasks, fresh)
                setMessage({ text: readMetersMessage(saved, more) })
              }}
            />
          )}
          <Message text={message?.text ?? null} onUndo={message?.onUndo} onExpire={() => setMessage(null)} />
        </section>
      </main>
      {tourOpen && <Tour onClose={closeTour} />}
    </>
  )
}

interface MayBeOverdueNamesProps {
  slug: string
  tasks: TaskRow[]
  equipments: EquipmentRow[]
}

function MayBeOverdueNames({ slug, tasks, equipments }: MayBeOverdueNamesProps) {
  const [first, second] = tasks.slice(0, MAY_BE_OVERDUE_LINKS).map(task => ({
    name: task.name,
    href: spacePath(slug, '/tasks/' + task.id),
    equipment: equipments.find(e => e.id === task.equipmentId)?.name ?? '',
  }))
  const { name: firstName, href: firstHref, equipment: firstEquipment } = first
  if (second === undefined) {
    return <Trans><a href={firstHref}>{firstName}</a> ({firstEquipment}).</Trans>
  }
  const { name: secondName, href: secondHref, equipment: secondEquipment } = second
  const more = tasks.length - MAY_BE_OVERDUE_LINKS
  if (more <= 0) {
    return (
      <Trans>
        <a href={firstHref}>{firstName}</a> ({firstEquipment}) and <a href={secondHref}>{secondName}</a> ({secondEquipment}).
      </Trans>
    )
  }
  const amount = formatNumber(more)
  return (
    <Trans>
      <a href={firstHref}>{firstName}</a> ({firstEquipment}), <a href={secondHref}>{secondName}</a> ({secondEquipment}) <Plural value={more} one={`and ${amount} more.`} other={`and ${amount} more.`} />
    </Trans>
  )
}

interface DoNextEmptyProps {
  slug: string
  tasks: TaskRow[]
}

/**
 * What Do next shows when it has no card (doc/gui/dashboard.md, "Do next"):
 * the first message — a green congratulations with its tick when nothing may
 * be overdue, a plain line otherwise —, then the info message that counts the
 * tasks set aside, with the link to the Can't do yet page, when there are
 * any. The icons are decorative: the text carries the meaning.
 */
function DoNextEmpty({ slug, tasks }: DoNextEmptyProps) {
  const { first, info } = doNextEmptyMessages(doNextEmptyCounts(tasks))
  return (
    <>
      {first.kind === 'green' ? (
        <div className="do-next__done">
          <Icon name="tick" size={28} className="do-next__done-icon" />
          <div>
            <p className="do-next__done-title">{first.title}</p>
            <p className="do-next__done-text">{first.text}</p>
          </div>
        </div>
      ) : (
        <p className="do-next__empty">{first.text}</p>
      )}
      {info !== null && (
        <div className="do-next__aside">
          <Icon name="info" size={28} className="do-next__aside-icon" />
          <p className="do-next__aside-text">{info.text}</p>
          <a className="do-next__aside-link" href={spacePath(slug, '/set-aside')}>
            {info.link}
          </a>
        </div>
      )}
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
  // A card shows the medium copy (doc/file-storage.md, "Small copies of photos").
  const thumbnail = equipmentThumbnail(equipment, 'medium')
  return (
    <Card
      href={spacePath(slug, '/tasks/' + task.id)}
      tour={main ? TOUR_TARGET.doNextCard : undefined}
      picture={thumbnail.kind === 'equipment-photo'
        ? <img src={thumbnail.url} alt={equipment?.name ?? ''} />
        : <span className="card__emoji" aria-hidden="true">{shownIcon(equipment?.icon)}</span>}
      title={task.name ?? ''}
      line={<>{equipment?.name ?? ''} · <span className={'text-' + (timing?.color ?? 'muted')}>{timing?.short ?? ''}</span></>}
    >
      <a className={(main ? 'button button--main' : 'button button--secondary') + ' do-next__log'} href={logWorkHref(slug, { taskId: task.id, equipmentId: null })}>
        <Trans id="Log work">Log work</Trans>
      </a>
      <button
        type="button"
        className="button button--text"
        data-tour={main ? TOUR_TARGET.setAsideButton : undefined}
        onClick={() => onSetAside(task)}
      >
        <Trans>Set aside</Trans>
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
  // A row keeps the small copy (doc/file-storage.md, "Small copies of photos").
  const thumbnail = equipmentThumbnail(equipment, 'small')
  return (
    <ListRow
      href={spacePath(slug, '/tasks/' + task.id)}
      thumbnail={thumbnail.kind === 'equipment-photo'
        ? <img src={thumbnail.url} alt={equipment?.name ?? ''} />
        : <span className="list-row__emoji" aria-hidden="true">{shownIcon(equipment?.icon)}</span>}
      title={task.name ?? ''}
      subtitle={equipment?.name ?? ''}
      value={<span className={'text-' + (timing?.color ?? 'muted')}>{timing?.short ?? ''}</span>}
    />
  )
}

interface HourMeterRowViewProps {
  slug: string
  row: HourMeterRow
  /** The row's equipment, for its picture; absent when the list did not give it. */
  equipment: EquipmentRow | undefined
}

/**
 * One equipment's line in Home's Hour meters block (doc/gui/dashboard.md,
 * "Hour meters"): its picture — the rows' small copy (#356) —, its name and
 * its reading with its age (the age alone in the warning color after 7
 * days), the line opening the equipment's page; then the
 * bar of its next work, with the hours used and left in text beside it (the
 * bar itself is hidden from screen readers, which read the text), the task's
 * name opening its page and "and N more within 10 h"; then the count of
 * tasks overdue by hours, alone when no task has hours left to show. No bar
 * where no task has hours left, and none with no reading yet.
 */
function HourMeterRowView({ slug, row, equipment }: HourMeterRowViewProps) {
  // A row keeps the small copy (doc/file-storage.md, "Small copies of photos").
  const thumbnail = equipmentThumbnail(equipment, 'small')
  return (
    <li className="hour-meters__row">
      <a className="hour-meters__equipment" href={spacePath(slug, '/equipments/' + row.equipmentId)}>
        <span className="hour-meters__thumb">
          {thumbnail.kind === 'equipment-photo'
            ? <img src={thumbnail.url} alt={row.name} />
            : <span className="hour-meters__emoji" aria-hidden="true">{shownIcon(equipment?.icon)}</span>}
        </span>
        <span className="hour-meters__name">{row.name}</span>
        <span className="hour-meters__reading">
          {row.readingText}
          {row.readingAge !== '' && (
            <span className={row.readingWarning ? 'text-warning' : undefined}>{row.readingAge}</span>
          )}
          {row.readingAfter}
        </span>
      </a>
      {row.next != null && (
        <div className="hour-meters__work">
          <span className="hour-meters__bar" aria-hidden="true">
            <span
              className={'hour-meters__fill' + (row.next.warning ? ' hour-meters__fill--warning' : '')}
              style={{ width: `${row.next.fill * 100}%` }}
            />
          </span>
          <span className="hour-meters__amounts">
            <span className="hour-meters__used">{row.next.usedText}</span>
            <span className={'hour-meters__left' + (row.next.warning ? ' text-warning' : '')}>{row.next.leftText}</span>
          </span>
          <span className="hour-meters__taskline">
            <a className="hour-meters__task" href={spacePath(slug, '/tasks/' + row.next.taskId)}>{row.next.name}</a>
            {row.next.moreText !== '' && <span className="hour-meters__within">{' '}{row.next.moreText}</span>}
          </span>
        </div>
      )}
      {row.overdueText !== '' && <p className="hour-meters__overdue">{row.overdueText}</p>}
    </li>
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
 * on the axis, and a list of the same lines for screen readers. Every position
 * comes from the lib; the section renders it and decides no date itself. The
 * visual timeline is hidden from screen readers, which get the list instead;
 * its rows stay clickable for a mouse but out of the tab order, which the
 * list's links keep.
 */
function ComingUpSection({ slug, timeline, period, showLate, isPhone, onChoosePeriod, onToggleLate }: ComingUpSectionProps) {
  const { lines, axis } = timeline
  const named = namedAxisMonths(axis.months, isPhone)
  const pct = (fraction: number) => `${fraction * 100}%`
  return (
    <section className="coming-up" data-tour={TOUR_TARGET.comingUp}>
      <div className="coming-up__header">
        <h2><Trans>Coming up</Trans></h2>
        <div className="coming-up__choices">
          {/* The label reads "Late tasks" on a phone, "Show late tasks" elsewhere. */}
          <label className="coming-up__late">
            <input type="checkbox" checked={showLate} onChange={onToggleLate} />
            <span className="coming-up__late-wide"><Trans>Show late tasks</Trans></span>
            <span className="coming-up__late-phone"><Trans>Late tasks</Trans></span>
          </label>
          <div className="coming-up__periods" role="group" aria-label={i18n._('How far ahead')}>
            {COMING_UP_PERIODS.map(option => (
              <button
                key={option.value}
                type="button"
                className="coming-up__period"
                aria-pressed={period === option.value}
                onClick={() => onChoosePeriod(option.value)}
              >
                {option.label()}
              </button>
            ))}
          </div>
        </div>
      </div>
      {lines.length === 0 ? (
        <p className="coming-up__empty"><Trans>Nothing in this period.</Trans></p>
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

interface ReadMetersModalProps {
  /** The hour meters due for a reading: one field each. */
  equipments: EquipmentRow[]
  onClose: () => void
  /**
   * Called once every given reading is saved, and when the form closes after
   * a partly refused save, with how many readings were saved over the form's
   * saves: the page closes the form, shows the message and reloads.
   */
  onSaved: (saved: number) => void | Promise<void>
}

/**
 * The Read the hour meters form (doc/gui/dashboard.md, "Hour meters"): one
 * form for every meter it is opened with, each reading saved on its own,
 * prefilled with the current reading and empty where there is none yet. Its
 * state is its own, dropped when it closes. A refused reading keeps the form
 * open with the server's reason beside its field, and the others are saved.
 * A field left as prefilled whose reading changed elsewhere stops the save and
 * takes the new one (doc/gui/interventions.md, "A reading that changed
 * elsewhere").
 * It is the shared FormDialog: Escape and Cancel ask Leave without saving?
 * when a field changed, and the dialog takes the focus and gives it back.
 */
function ReadMetersModal({ equipments, onClose, onSaved }: ReadMetersModalProps) {
  // The values the form opened with, emptied by a refused save: a refused
  // reading is not saved, so closing still asks, even one left as prefilled.
  const [baseline, setBaseline] = useState<ReadMetersValues>(() => newReadMetersForm(equipments))
  const [form, setForm] = useState<ReadMetersValues>(() => newReadMetersForm(equipments))
  const [saving, setSaving] = useState(false)
  const [failures, setFailures] = useState<ReadMetersFailure[]>([])
  // How many readings were saved over the form's saves.
  const [savedCount, setSavedCount] = useState(0)
  // The fields the user typed in: what was typed is saved as typed.
  const [typed, setTyped] = useState<Record<number, boolean>>({})
  // The readings read again, when one had changed elsewhere, and the notes under the changed fields.
  const [readNow, setReadNow] = useState<Record<number, ReadingNow>>({})
  const [readingNotes, setReadingNotes] = useState<Record<number, string>>({})
  const [checkError, setCheckError] = useState<string | null>(null)
  const meters = withReadings(equipments, readNow)

  const setReading = (equipmentId: number, value: string) => {
    setTyped(t => ({ ...t, [equipmentId]: true }))
    setForm(f => ({ readings: { ...f.readings, [equipmentId]: value } }))
  }

  async function onSave() {
    if (saving || !canSaveReadMeters(form, meters)) return
    setSaving(true)
    setFailures([])
    setReadingNotes({})
    setCheckError(null)
    const check = await checkReadings(readMetersFieldsOf(form, meters, typed), stepEquipmentApi)
    if (check.kind === 'failed') {
      setCheckError(check.reason)
      setSaving(false)
      return
    }
    if (check.changed.length > 0) {
      setReadNow(now => ({ ...now, ...check.readings }))
      // In the values the form opened with too: nothing was typed in these fields.
      setForm(f => withMeterReadings(f, check.changed, check.readings))
      setBaseline(f => withMeterReadings(f, check.changed, check.readings))
      setReadingNotes(changedNotes(check.changed, check.readings, 'form'))
      setSaving(false)
      return
    }
    const result = await saveReadMeters(form, meters, readMetersApi)
    const total = savedCount + result.saved
    if (result.failures.length === 0) {
      await onSaved(total)
      return
    }
    setSavedCount(total)
    setFailures(result.failures)
    // The readings saved are cleared, so a second Save does not save them
    // again.
    const failed = new Set(result.failures.map(f => f.equipmentId))
    const kept = keepOnlyFailed(form, { readings: failed })
    setForm(kept)
    setBaseline({ readings: {} })
    setSaving(false)
  }

  // Closing after a partly refused save reports what was saved and reloads
  // Home, as a save that went through does; with nothing saved yet, the
  // form simply closes.
  function dismiss() {
    if (savedCount === 0) {
      onClose()
      return
    }
    void onSaved(savedCount)
  }

  return (
    <FormDialog
      title={readMetersTitle()}
      initialValues={baseline}
      values={form}
      saveLabel={i18n._('Save')}
      saveDisabled={!canSaveReadMeters(form, meters)}
      onSave={onSave}
      saving={saving}
      onClose={dismiss}
    >
      <p className="form-field__hint">{readMetersHint()}</p>
      {checkError !== null && <div className="flash flash--error">{checkError}</div>}
      {meters.map(eq => {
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
            {equipmentId in readingNotes && <ReadingNote text={readingNotes[equipmentId]} />}
            {failure && <div className="flash flash--error">{failure}</div>}
          </div>
        )
      })}
    </FormDialog>
  )
}

