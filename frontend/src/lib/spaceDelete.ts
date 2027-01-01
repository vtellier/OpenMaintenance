import { i18n } from '@lingui/core'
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

type ListPosition = 'none' | 'first' | 'middle' | 'last'

function listPositions(counts: DeleteCounts): Record<keyof DeleteCounts, ListPosition> {
  const present = [counts.equipments > 0, counts.tasks > 0, counts.interventions > 0, counts.photos > 0]
  const shown = present.map((p, i) => (p ? i : -1)).filter(i => i !== -1)
  const first = shown[0]
  const last = shown[shown.length - 1]
  const at = (i: number): ListPosition => (!present[i] ? 'none' : i === first ? 'first' : i === last ? 'last' : 'middle')
  return { equipments: at(0), tasks: at(1), interventions: at(2), photos: at(3) }
}

/**
 * The delete page's sentence: what is lost (a count of zero is left out), and
 * that the members keep their accounts. A space with no equipment is empty.
 */
export function deleteSummary(counts: DeleteCounts, members: number): string {
  const pos = listPositions(counts)
  if (pos.equipments === 'none' && pos.tasks === 'none' && pos.interventions === 'none' && pos.photos === 'none') {
    return i18n._('The space is empty. {members, plural, one {Its {amountMembers} member loses access; their account stays.} other {Its {amountMembers} members lose access; their accounts stay.}} This cannot be undone.', { members, amountMembers: formatNumber(members) })
  }
  return i18n._("This deletes {posEquipments, select, none {} other {{equipments, plural, one {{amountEquipments} equipment} other {{amountEquipments} equipment}}}}{posTasks, select, none {} other {{posTasks, select, first {} middle {, } last { and }}{tasks, plural, one {{amountTasks} task} other {{amountTasks} tasks}}}}{posInterventions, select, none {} other {{posInterventions, select, first {} middle {, } last { and }}{interventions, plural, one {{amountInterventions} job} other {{amountInterventions} jobs}}}}{posPhotos, select, none {} other {{posPhotos, select, first {} last { and }}{photos, plural, one {{amountPhotos} photo} other {{amountPhotos} photos}}}}, with the equipment's documents. {members, plural, one {Its {amountMembers} member loses access; their account stays.} other {Its {amountMembers} members lose access; their accounts stay.}} This cannot be undone.", {
    posEquipments: pos.equipments,
    posTasks: pos.tasks,
    posInterventions: pos.interventions,
    posPhotos: pos.photos,
    equipments: counts.equipments,
    amountEquipments: formatNumber(counts.equipments),
    tasks: counts.tasks,
    amountTasks: formatNumber(counts.tasks),
    interventions: counts.interventions,
    amountInterventions: formatNumber(counts.interventions),
    photos: counts.photos,
    amountPhotos: formatNumber(counts.photos),
    members,
    amountMembers: formatNumber(members),
  })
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
    const failure = await failureOf(err, { fallback: i18n._('Could not delete the space. Try again.'), byStatus: { 403: ownersOnlyText() } })
    return failure.status === 404 ? spaceGone : failure.message
  }
}
