import { useCallback, useEffect, useRef, useState } from 'react'
import { EquipmentApi, InterventionApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LoadFailed } from '@/components/LoadFailed'
import { LogWorkStep2 } from '@/components/LogWorkStep2'
import { PageLoading } from '@/components/PageLoading'
import { apiToday } from '@/lib/calendar-date'
import { byName } from '@/lib/equipmentGroups'
import { equipmentChoices } from '@/lib/interventionForm'
import {
  continueLabel, equipmentFilterPreset, jobCount, logWorkEntry, logWorkSections,
} from '@/lib/logWorkStep1'
import { initialDetailsValues, step2Jobs } from '@/lib/logWorkStep2'
import type { LogWorkDetailsValues } from '@/lib/logWorkStep2'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import { timingText } from '@/lib/timingText'

const taskApi = new TaskApi(apiConfig)
const equipmentApi = new EquipmentApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

/**
 * The Log work page `/s/:slug/log`, step 1, choose the jobs
 * (doc/gui/interventions.md, "Step 1: choose the jobs"): the space's tasks to
 * tick, by section — Overdue, Can't do yet, Everything else, and Out of
 * service folded — in urgency order, each with its equipment and its timing
 * text; a filter by task or equipment name that never unticks; a one-off
 * repair with the equipment it was on; and the Continue button, always in
 * view, whose count is the ticked tasks plus the one-off repair.
 *
 * The three ways in are read from the address once ("Where it opens from"):
 * nothing ticked, `?task=12` ticked and opened at step 2, and `?equipment=4`,
 * whose tasks step 1 shows through the filter, preset to the equipment's
 * name. The page holds both steps' state, so Add or remove jobs and Continue
 * lose nothing. Saving belongs to the next slice of the issue.
 */
export function LogWorkPage({ slug }: { slug: string }) {
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [equipments, setEquipments] = useState<EquipmentRow[]>([])
  const [interventions, setInterventions] = useState<InterventionRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  // The way in, read once from the address.
  const [entry] = useState(() => logWorkEntry(window.location.search))
  // A task page or a Home card opens at step 2; the rest opens at step 1.
  const [step, setStep] = useState<1 | 2>(() => (entry.taskId === null ? 1 : 2))
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set(entry.taskId === null ? [] : [entry.taskId]))
  const [filter, setFilter] = useState('')
  const [oneOffText, setOneOffText] = useState('')
  const [oneOffEquipmentId, setOneOffEquipmentId] = useState<number | null>(null)
  const [outOfServiceOpen, setOutOfServiceOpen] = useState(false)
  // Step 2's form, held here so that going back to step 1 loses nothing.
  const [details, setDetails] = useState<LogWorkDetailsValues>(() => initialDetailsValues())

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state.
  const reloads = useRef(0)
  // The filter an equipment page opens with is applied once, at the load.
  const presetApplied = useRef(false)
  // The way in is checked against the loaded tasks once: a `?task=` address
  // that names a gone task falls back to step 1, where it counts for nothing.
  const entryStepChecked = useRef(false)

  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    try {
      const [rawTasks, rawEquipments, rawInterventions] = await Promise.all([
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
        equipmentApi.listEquipments({ slug }, { signal }),
        interventionApi.listInterventions({ slug }, { signal }),
      ])
      if (signal?.aborted || call !== reloads.current) return
      const loadedEquipments = rawEquipments.map(toEquipmentRow)
      setTasks(rawTasks.map(toTaskRow))
      setEquipments(loadedEquipments)
      setInterventions(rawInterventions.map(toInterventionRow))
      if (!presetApplied.current && entry.equipmentId !== null) {
        presetApplied.current = true
        setFilter(equipmentFilterPreset(entry.equipmentId, loadedEquipments))
      }
      if (!entryStepChecked.current) {
        entryStepChecked.current = true
        if (entry.taskId !== null && !rawTasks.some(t => t.id === entry.taskId)) setStep(1)
      }
      setLoaded(true)
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setLoadError('Could not load the tasks. Try again.')
      setLoaded(true)
    }
  }, [slug, entry.equipmentId, entry.taskId])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  function onToggle(task: TaskRow) {
    if (task.id == null) return
    const id = task.id
    setTicked(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (!loaded) return <PageLoading title="Log work" />

  if (loadError !== null) {
    return (
      <section className="page">
        <LoadFailed message={loadError} onRetry={() => reload()} />
      </section>
    )
  }

  const sections = logWorkSections(tasks, equipments, filter)
  const count = jobCount(ticked, tasks, oneOffText)
  const equipmentNameOf = (task: TaskRow) => equipments.find(e => e.id === task.equipmentId)?.name ?? ''
  // The equipment a one-off repair was on: those in service first, then the
  // decommissioned ones, marked (lib/interventionForm.ts).
  const choices = equipmentChoices([...equipments].sort(byName))
  const oneOffEquipment = oneOffEquipmentId ?? choices[0]?.id ?? null

  if (step === 2) {
    return (
      <LogWorkStep2
        jobs={step2Jobs(ticked, tasks, oneOffText, oneOffEquipment)}
        equipments={equipments}
        interventions={interventions}
        values={details}
        onChange={setDetails}
        onBack={() => setStep(1)}
      />
    )
  }

  return (
    <section className="page log-work">
      <h1>Log work</h1>
      <p className="log-work__lead">Tick everything you did. You give the date and place once.</p>
      <input
        type="search"
        className="log-work__filter"
        aria-label="Filter tasks"
        placeholder="Filter by task or equipment"
        value={filter}
        onChange={e => setFilter(e.target.value)}
      />
      {sections.length === 0 ? (
        <p className="page__empty">No task matches.</p>
      ) : (
        sections.map(section => {
          const folded = section.id === 'out-of-service'
          const shown = folded && !outOfServiceOpen ? [] : section.tasks
          return (
            <section key={section.id} className="log-work__section">
              <h2>
                {folded ? (
                  <button
                    type="button"
                    className="log-work__fold"
                    aria-expanded={outOfServiceOpen}
                    onClick={() => setOutOfServiceOpen(open => !open)}
                  >
                    {section.heading}
                  </button>
                ) : section.heading}
              </h2>
              {shown.map(task => (
                <TaskChoice
                  key={task.id}
                  task={task}
                  equipmentName={equipmentNameOf(task)}
                  checked={task.id != null && ticked.has(task.id)}
                  onToggle={onToggle}
                />
              ))}
            </section>
          )
        })
      )}
      <section className="log-work__section">
        <h2>Something else?</h2>
        <div className="log-work__one-off">
          <div className="form-field">
            <label className="form-field__label" htmlFor="log-work-one-off">One-off repair</label>
            <input
              id="log-work-one-off"
              type="text"
              placeholder="What did you fix?"
              value={oneOffText}
              onChange={e => setOneOffText(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label className="form-field__label" htmlFor="log-work-one-off-equipment">On</label>
            <select
              id="log-work-one-off-equipment"
              value={oneOffEquipment === null ? '' : String(oneOffEquipment)}
              onChange={e => setOneOffEquipmentId(e.target.value === '' ? null : Number(e.target.value))}
            >
              {choices.map(choice => (
                <option key={choice.id} value={choice.id}>{choice.label}</option>
              ))}
            </select>
          </div>
        </div>
      </section>
      <div className="log-work__continue-bar">
        <button
          type="button"
          className="button button--main log-work__continue"
          disabled={count === 0}
          onClick={() => setStep(2)}
        >
          {continueLabel(count)}
        </button>
      </div>
    </section>
  )
}

/** A task to tick: its checkbox, its name, its equipment and its timing text. */
function TaskChoice({ task, equipmentName, checked, onToggle }: {
  task: TaskRow
  equipmentName: string
  checked: boolean
  onToggle: (task: TaskRow) => void
}) {
  const timing = timingText(task)
  return (
    <label className="list-row log-work__task">
      <input type="checkbox" checked={checked} onChange={() => onToggle(task)} />
      <span className="list-row__text">
        <span className="list-row__title">{task.name}</span>
        <span className="list-row__subtitle">{equipmentName}</span>
        {timing !== null && <span className={`list-row__subtitle text-${timing.color}`}>{timing.short}</span>}
      </span>
    </label>
  )
}
