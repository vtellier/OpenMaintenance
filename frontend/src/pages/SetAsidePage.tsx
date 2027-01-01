import { i18n } from '@lingui/core'
import { t } from '@lingui/core/macro'
import { useCallback, useEffect, useRef, useState } from 'react'
import { EquipmentApi, TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LoadFailed } from '@/components/LoadFailed'
import { Message } from '@/components/Message'
import { PageLoading } from '@/components/PageLoading'
import { PageTopBar } from '@/components/PageTopBar'
import { Trans } from '@lingui/react/macro'
import { useSetAsideActions } from '@/hooks/useSetAsideActions'
import { apiToday } from '@/lib/calendar-date'
import { toEquipmentRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import {
  cantDoYetTitle, nothingSetAsideText, setAsidePageIntro, setAsideRowSubtitle, setAsideSections,
} from '@/lib/setAside'
import { spacePath } from '@/lib/spaceAddress'
import { timingText } from '@/lib/timingText'

const taskApi = new TaskApi(apiConfig)
const equipmentApi = new EquipmentApi(apiConfig)

/**
 * The Can't do yet page `/s/:slug/set-aside` (doc/gui/tasks.md, "Can't do yet
 * page"): the space's set-aside tasks, one section per reason that has some,
 * in urgency order. Each row is the task's name (a link to its page), its
 * equipment, who or what, the return date, its timing text, and Bring back,
 * which acts at once with Undo. "Nothing is set aside." when there are none.
 */
export function SetAsidePage({ slug }: { slug: string }) {
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [equipments, setEquipments] = useState<EquipmentRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Two reloads can overlap, and the older one's response can land last. Each
  // reload counts itself, and only the latest one sets state.
  const reloads = useRef(0)

  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    try {
      const [rawTasks, rawEquipments] = await Promise.all([
        taskApi.listTasks({ slug, today: apiToday() }, { signal }),
        equipmentApi.listEquipments({ slug }, { signal }),
      ])
      if (signal?.aborted || call !== reloads.current) return
      setTasks(rawTasks.map(toTaskRow))
      setEquipments(rawEquipments.map(toEquipmentRow))
      setLoadError(null)
      setLoaded(true)
    } catch {
      if (signal?.aborted || call !== reloads.current) return
      setLoadError(i18n._('Could not load the tasks set aside. Try again.'))
      setLoaded(true)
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

  // The list a set-aside change answers: the row and its section update
  // without a reload.
  function applyRow(row: TaskRow) {
    setTasks(ts => ts.map(t => (t.id === row.id ? row : t)))
  }

  // Bring back, Undo and their message, shared with the task page.
  const { message, actionError, onBringBack, clearMessage } = useSetAsideActions(applyRow)

  if (!loaded) return <PageLoading title={cantDoYetTitle()} />

  if (loadError !== null) {
    return (
      <section className="page">
        <LoadFailed message={loadError} onRetry={() => reload()} />
      </section>
    )
  }

  const sections = setAsideSections(tasks)
  const equipmentNameOf = (task: TaskRow) => equipments.find(e => e.id === task.equipmentId)?.name ?? ''

  return (
    <section className="page set-aside-page">
      {actionError && <div className="flash flash--error" role="alert">{actionError}</div>}
      <PageTopBar back={{ href: spacePath(slug), label: t`Home` }} />
      <h1>{cantDoYetTitle()}</h1>
      <p className="text-muted">{setAsidePageIntro()}</p>
      {sections.length === 0
        ? <p>{nothingSetAsideText()}</p>
        : sections.map(section => (
          <section key={section.reason}>
            <h2>{section.heading}</h2>
            {section.tasks.map(task => {
              const timing = timingText(task)
              return (
                <div key={task.id} className="list-row">
                  <a className="list-row__text list-row__link" href={spacePath(slug, '/tasks/' + task.id)}>
                    <span className="list-row__title">{task.name}</span>
                    {task.setAside != null && (
                      <span className="list-row__subtitle">{setAsideRowSubtitle(task.setAside, equipmentNameOf(task))}</span>
                    )}
                    {timing != null && (
                      <span className={`list-row__subtitle text-${timing.color}`}>{timing.short}</span>
                    )}
                  </a>
                  <button type="button" className="button button--secondary" onClick={() => void onBringBack(task)}>
                    <Trans>Bring back</Trans>
                  </button>
                </div>
              )
            })}
          </section>
        ))}
      <Message text={message?.text ?? null} onUndo={message?.onUndo} onExpire={clearMessage} />
    </section>
  )
}
