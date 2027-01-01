import { formatNumber } from '@/lib/locale'
import { failureOf } from '@/lib/accountFailure'
import { ownersOnlyText } from '@/lib/refusals'
import { spaceGone } from '@/lib/spaces'

// The space's delete page (doc/gui/spaces.md, "Delete page"). The page only renders.

/** What deleting the space takes with it, from the space's lists. */
export interface DeleteCounts {
  equipments: number
  tasks: number
  interventions: number
  photos: number
}

/** The equipments (decommissioned included), tasks and interventions of the space, and the sum of the tasks' and the interventions' photo counts. */
export function deleteCountsOf(
  equipments: ReadonlyArray<unknown>,
  tasks: ReadonlyArray<{ photoCount?: number }>,
  interventions: ReadonlyArray<{ photoCount?: number }>,
): DeleteCounts {
  const photosOf = (rows: ReadonlyArray<{ photoCount?: number }>) => rows.reduce((sum, r) => sum + (r.photoCount ?? 0), 0)
  return {
    equipments: equipments.length,
    tasks: tasks.length,
    interventions: interventions.length,
    photos: photosOf(tasks) + photosOf(interventions),
  }
}

const noun = (n: number, singular: string, plural = singular + 's') => `${formatNumber(n)} ${n === 1 ? singular : plural}`

/**
 * The delete page's sentence: what is lost (a count of zero is left out), and
 * that the members keep their accounts. A space with no equipment is empty.
 */
export function deleteSummary(counts: DeleteCounts, members: number): string {
  const parts = [
    counts.equipments > 0 && noun(counts.equipments, 'equipment', 'equipment'),
    counts.tasks > 0 && noun(counts.tasks, 'task'),
    counts.interventions > 0 && noun(counts.interventions, 'job'),
    counts.photos > 0 && noun(counts.photos, 'photo'),
  ].filter((p): p is string => p !== false)
  const lost = parts.length === 0
    ? 'The space is empty.'
    : `This deletes ${parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1]}, with the equipment's documents.`
  const people = members === 1
    ? 'Its 1 member loses access; their account stays.'
    : `Its ${members} members lose access; their accounts stay.`
  return `${lost} ${people} This cannot be undone.`
}

/** Delete is enabled once the field holds the space's name exactly, ignoring spaces at either end. */
export function canDeleteSpace(name: string, typed: string): boolean {
  return typed.trim() === name
}

/** The part of the generated SpacesApi that deletes a space. */
export interface SpaceDeleter {
  deleteSpace(req: { slug: string }): Promise<unknown>
}

/** Deletes the space with all its data; a 404 means this address names none of the account's spaces, so it is not a success. Resolves to null, to `spaceGone` (404), or to the reason it failed. */
export async function deleteSpace(slug: string, api: SpaceDeleter): Promise<string | typeof spaceGone | null> {
  try {
    await api.deleteSpace({ slug })
    return null
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: 'Could not delete the space. Try again.', byStatus: { 403: ownersOnlyText() } })
    return failure.status === 404 ? spaceGone : failure.message
  }
}
