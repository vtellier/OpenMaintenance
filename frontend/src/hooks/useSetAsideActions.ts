import { i18n } from '@lingui/core'
import { useState } from 'react'
import { TaskApi } from '@generated/api'
import { apiConfig } from '@/api/config'
import { toTaskRow } from '@/lib/rows'
import type { SetAsideRow, TaskRow } from '@/lib/rows'
import {
  bringBack, bringBackMessage, saveSetAside, setAsideInputOfRow, setAsideMessage,
} from '@/lib/setAside'

const taskApi = new TaskApi(apiConfig)

/** What the set-aside actions give the page to render. */
export interface SetAsideActions {
  /** The message of the last change, with what Undo does when there is one. */
  message: { text: string, onUndo?: () => void } | null
  actionError: string | null
  /** Bring the task back at once, with Undo (doc/gui/tasks.md, "Set aside"). */
  onBringBack: (task: TaskRow) => Promise<void>
  /** What saving the Set aside form does: the row applies, the message shows with Undo. */
  onSetAsideSaved: (taskId: number, row: TaskRow, previous: SetAsideRow | null) => void
  /** A message without an Undo, for the page's other flows. */
  showMessage: (text: string) => void
  clearMessage: () => void
}

/**
 * The set-aside actions the task page and the Can't do yet page share
 * (doc/gui/tasks.md, "Set aside"; doc/data-model.md, "Set aside"): Bring back
 * at once with Undo, Undo of a set-aside change, and the message and error
 * they show. The page gives how a changed row applies to its own state; a
 * change updates the row without a reload.
 */
export function useSetAsideActions(applyRow: (row: TaskRow) => void): SetAsideActions {
  const [message, setMessage] = useState<{ text: string, onUndo?: () => void } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Undo of a set-aside change: the values it had before, or brought back
  // when it had none (doc/data-model.md, "Set aside").
  async function restoreSetAside(taskId: number, previous: SetAsideRow | null) {
    setActionError(null)
    const result = previous == null
      ? await bringBack(taskId, taskApi)
      : await saveSetAside(taskId, setAsideInputOfRow(previous), taskApi)
    if (result.task == null) {
      setActionError(result.failure ?? i18n._('Failed to undo'))
      return
    }
    applyRow(toTaskRow(result.task))
    setMessage(null)
  }

  async function onBringBack(task: TaskRow) {
    const taskId = task.id
    if (taskId == null || task.setAside == null) return
    const previous = task.setAside
    setActionError(null)
    const result = await bringBack(taskId, taskApi)
    if (result.task == null) {
      setActionError(result.failure ?? i18n._('Failed to bring the task back'))
      return
    }
    applyRow(toTaskRow(result.task))
    setMessage({ text: bringBackMessage(), onUndo: () => { void restoreSetAside(taskId, previous) } })
  }

  function onSetAsideSaved(taskId: number, row: TaskRow, previous: SetAsideRow | null) {
    setActionError(null)
    applyRow(row)
    setMessage({ text: setAsideMessage(), onUndo: () => { void restoreSetAside(taskId, previous) } })
  }

  return {
    message,
    actionError,
    onBringBack,
    onSetAsideSaved,
    showMessage: text => setMessage({ text }),
    clearMessage: () => setMessage(null),
  }
}
