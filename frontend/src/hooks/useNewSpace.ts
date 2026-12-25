import { useState } from 'react'
import { SpacesApi } from '@generated/api'
import type { SpaceDrawing } from '@generated/api/models/SpaceDrawing'
import { apiConfig } from '@/api/config'
import { canCreateSpace, saveNewSpace } from '@/lib/spaces'
import { spacePath } from '@/lib/spaceAddress'

const spacesApi = new SpacesApi(apiConfig)

/**
 * The state of a "new space" form, shared by the New space dialog and Create
 * your first space (doc/gui/spaces.md): the name, the drawing, the busy flag
 * and the server's reason. `create` opens the new space's Dashboard on success,
 * calling `beforeOpen` just before (the dialog's leave guard lets it through).
 */
export function useNewSpace() {
  const [name, setName] = useState('')
  const [drawing, setDrawing] = useState<SpaceDrawing>('none')
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const canCreate = canCreateSpace(name)

  async function create(beforeOpen?: () => void) {
    if (creating || !canCreate) return
    setCreating(true)
    setError(null)
    const result = await saveNewSpace(name, spacesApi, drawing)
    if ('space' in result) {
      beforeOpen?.()
      window.location.href = spacePath(result.space.slug)
      return
    }
    setError(result.error)
    setCreating(false)
  }

  return { name, setName, drawing, setDrawing, error, creating, canCreate, create }
}
