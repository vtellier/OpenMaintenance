import type { ReactNode } from 'react'
import { EquipmentApi, InterventionApi, SpacesApi, TaskApi } from '@generated/api'
import type { Space } from '@generated/api'
import { App, AppShell } from '@/App'
import { apiConfig } from '@/api/config'
import { NotFound } from '@/components/NotFound'
import { SpaceNotFound } from '@/components/SpaceNotFound'
import { spaceScreen } from '@/lib/spaceSettings'
import { landingOf, landingSpace, legacySpacePage, parseSpaceAddress, spacePage, spacePath } from '@/lib/spaceAddress'
import type { SpacePageKind } from '@/lib/spaceAddress'
import { readLastSpace, writeLastSpace } from '@/lib/lastSpace'
import { toEquipmentRow } from '@/lib/rows'
import { i18n } from '@lingui/core'
import { AgentsPage } from '@/pages/AgentsPage'
import { ChangePasswordPage } from '@/pages/ChangePasswordPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { EquipmentCorrectHoursPage } from '@/pages/EquipmentCorrectHoursPage'
import { EquipmentDeletePage } from '@/pages/EquipmentDeletePage'
import { EquipmentDetailPage } from '@/pages/EquipmentDetailPage'
import { EquipmentEditPage } from '@/pages/EquipmentEditPage'
import { EquipmentHoursPage } from '@/pages/EquipmentHoursPage'
import { EquipmentReportPage } from '@/pages/EquipmentReportPage'
import { SecondFactorPage } from '@/pages/SecondFactorPage'
import { SearchPage } from '@/pages/SearchPage'
import { SetAsidePage } from '@/pages/SetAsidePage'
import { EquipmentsPage } from '@/pages/EquipmentsPage'
import { HistoryPage } from '@/pages/HistoryPage'
import { InvitePage } from '@/pages/InvitePage'
import { LogWorkPage } from '@/pages/LogWorkPage'
import { NoSpacePage } from '@/pages/NoSpacePage'
import { PastWorkPage } from '@/pages/PastWorkPage'
import { SetPasswordPage } from '@/pages/SetPasswordPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { SignInPage } from '@/pages/SignInPage'
import { SpaceDeletePage } from '@/pages/SpaceDeletePage'
import { SpacePage } from '@/pages/SpacePage'
import { TaskPage } from '@/pages/TaskPage'

export interface Page {
  description: string
  title: string
  view: ReactNode
  /**
   * The pathname the address becomes before the page renders (`/` opens a
   * space; an old address moves under `/s/<slug>/`). `entry-client.tsx`
   * replaces the address with it, keeping its query string and hash, so Back
   * does not return to the old one.
   */
  replaceUrl?: string
}

const equipmentApi = new EquipmentApi(apiConfig)
const spacesApi = new SpacesApi(apiConfig)
const taskApi = new TaskApi(apiConfig)
const interventionApi = new InterventionApi(apiConfig)

/**
 * The account's spaces, or null when the list could not be read. A 401 never
 * resolves: the API client's middleware is already sending the browser to the
 * sign-in page.
 */
async function loadSpaces(): Promise<Space[] | null> {
  try {
    return await spacesApi.listSpaces()
  } catch {
    return null
  }
}

/**
 * The space `/` opens, or for a page of no space, the current one: the last
 * used on this device while it is still the account's, otherwise the first
 * listed. When the list cannot be read, the last used is trusted; its page
 * then says what is wrong.
 */
function chooseSpace(spaces: Space[] | null): string | null {
  const lastUsed = readLastSpace()
  return spaces === null ? lastUsed : landingSpace(spaces, lastUsed)
}

/** An equipment's name and space, read by id; null when it cannot be (not found, outside the account's spaces, the server down). */
async function lookUpEquipment(id: number): Promise<{ name: string | null, space: string | null } | null> {
  try {
    const raw = await equipmentApi.getEquipment({ id })
    return { name: toEquipmentRow(raw).name ?? null, space: raw.space ?? null }
  } catch {
    return null
  }
}

/** A task's name and space, read by id through its equipment; null when it cannot be (gone, outside the account's spaces, the server down). */
async function lookUpTask(id: number): Promise<{ name: string | null, space: string | null } | null> {
  try {
    const task = await taskApi.getTask({ id })
    if (task.equipmentId == null) return null
    const raw = await equipmentApi.getEquipment({ id: task.equipmentId })
    return { name: task.name ?? null, space: raw.space ?? null }
  } catch {
    return null
  }
}

/** A job's name and space, read by id through its equipment; null when it cannot be (gone, outside the account's spaces, the server down). */
async function lookUpIntervention(id: number): Promise<{ name: string | null, space: string | null } | null> {
  try {
    const inv = await interventionApi.getIntervention({ id })
    if (inv.equipmentId == null) return null
    const raw = await equipmentApi.getEquipment({ id: inv.equipmentId })
    let name: string | null = inv.exceptionalLabel ?? null
    if (inv.taskId != null) {
      const task = await taskApi.getTask({ id: inv.taskId })
      name = task.name ?? null
    }
    return { name, space: raw.space ?? null }
  } catch {
    return null
  }
}

/** The page of a space, in the shell. `rest` is its path inside the space; `name` the equipment's, for its title. */
function spaceView(slug: string, page: SpacePageKind, rest: string, name: string | null, spaces: Space[] | null): Page {
  const currentPath = spacePath(slug, rest)
  const shell = (content: ReactNode) => <App currentPath={currentPath} slug={slug} spaces={spaces}>{content}</App>
  switch (page.page) {
    case 'dashboard': {
      const spaceName = spaces?.find(s => s.slug === slug)?.name ?? null
      // Home brings its own header and <main> (the header spans the full
      // width and joins the top bar), so it sits in the shell without the
      // shell's <main>.
      return {
        description: 'Home — upcoming and overdue maintenance tasks',
        title: i18n._('Home | OpenMaintenance'),
        view: (
          <AppShell currentPath={currentPath} slug={slug} spaces={spaces}>
            <DashboardPage slug={slug} spaceName={spaceName} spaces={spaces} />
          </AppShell>
        ),
      }
    }
    case 'equipments':
      return { description: 'All equipment', title: i18n._('Equipment | OpenMaintenance'), view: shell(<EquipmentsPage slug={slug} />) }
    case 'history':
      return { description: 'History of all jobs', title: i18n._('History | OpenMaintenance'), view: shell(<HistoryPage slug={slug} />) }
    case 'past-work': {
      const label = name ?? i18n._('Job #{id}', { id: page.id })
      return { description: `${label} — past work`, title: i18n._("{0} | OpenMaintenance", { 0: label }), view: shell(<PastWorkPage slug={slug} interventionId={page.id} nameHint={name} />) }
    }
    case 'space':
      return { description: 'Space settings', title: i18n._('Space settings | OpenMaintenance'), view: shell(<SpacePage slug={slug} />) }
    case 'space-delete':
      return { description: 'Delete the space', title: i18n._('Delete space | OpenMaintenance'), view: shell(<SpaceDeletePage slug={slug} />) }
    case 'task': {
      const label = name ?? i18n._('Task #{id}', { id: page.id })
      return { description: `${label} details`, title: i18n._("{0} | OpenMaintenance", { 0: label }), view: shell(<TaskPage slug={slug} taskId={page.id} nameHint={name} />) }
    }
    case 'set-aside':
      return { description: 'Tasks set aside', title: i18n._("Can't do yet | OpenMaintenance"), view: shell(<SetAsidePage slug={slug} />) }
    case 'log':
      return { description: 'Log work — choose the jobs', title: i18n._('Log work | OpenMaintenance'), view: shell(<LogWorkPage slug={slug} />) }
    case 'search': {
      const spaceName = spaces?.find(s => s.slug === slug)?.name ?? null
      return { description: 'Search everything written in the space', title: i18n._('Search | OpenMaintenance'), view: shell(<SearchPage slug={slug} spaceName={spaceName} />) }
    }
    case 'equipment':
      switch (page.view) {
        case 'detail': {
          const label = name ?? i18n._('Equipment #{id}', { id: page.id })
          return { description: `${label} details`, title: i18n._("{0} | OpenMaintenance", { 0: label }), view: shell(<EquipmentDetailPage slug={slug} equipmentId={page.id} tab={page.tab} />) }
        }
        case 'edit':
          return { description: 'Edit equipment', title: i18n._('Edit equipment | OpenMaintenance'), view: shell(<EquipmentEditPage slug={slug} equipmentId={page.id} />) }
        case 'hours':
          return { description: 'Update hour meter reading', title: i18n._('Update hours | OpenMaintenance'), view: shell(<EquipmentHoursPage slug={slug} equipmentId={page.id} />) }
        case 'correct-hours':
          return { description: 'Correct hour meter reading', title: i18n._('Correct reading | OpenMaintenance'), view: shell(<EquipmentCorrectHoursPage slug={slug} equipmentId={page.id} />) }
        case 'delete':
          return { description: 'Delete equipment', title: i18n._('Delete equipment | OpenMaintenance'), view: shell(<EquipmentDeletePage slug={slug} equipmentId={page.id} />) }
        case 'report': {
          const label = name ?? i18n._('Equipment #{id}', { id: page.id })
          return { description: `${label} report`, title: i18n._("{0} report | OpenMaintenance", { 0: label }), view: shell(<EquipmentReportPage slug={slug} equipmentId={page.id} />) }
        }
      }
  }
}

/** What an account in no space sees at `/`. */
function noSpacePage(pathname: string, spaces: Space[] | null): Page {
  return {
    description: 'Home — upcoming and overdue maintenance tasks',
    title: i18n._('Home | OpenMaintenance'),
    view: <App currentPath={pathname} slug={null} spaces={spaces}><NoSpacePage /></App>,
  }
}

/** What `/` shows when the spaces could not be read and no space is remembered: not that the account has none. */
function spacesUnreadablePage(pathname: string): Page {
  return {
    description: 'Home — upcoming and overdue maintenance tasks',
    title: i18n._('Home | OpenMaintenance'),
    view: (
      <App currentPath={pathname} slug={null} spaces={null}>
        <section className="page">
          <div className="flash flash--error" role="alert">{i18n._('Could not load your spaces. Try again.')}</div>
        </section>
      </App>
    ),
  }
}

/** Whether the list is readable and `slug` is none of the account's spaces. */
function isForeignSpace(spaces: Space[] | null, slug: string): spaces is Space[] {
  return spaces !== null && !spaces.some(s => s.slug === slug)
}

/** Space not found, in the shell; the navigation links to a space of the account's, never to the address asked for. */
function spaceNotFoundPage(pathname: string, spaces: Space[]): Page {
  return {
    description: 'Space not found',
    title: i18n._('Space not found | OpenMaintenance'),
    view: <AppShell currentPath={pathname} slug={chooseSpace(spaces)} spaces={spaces}><SpaceNotFound /></AppShell>,
  }
}

/**
 * A page of the space at `/s/<slug>/` that is not an equipment's: it opens when
 * the slug is one of the account's spaces, otherwise Space not found. An
 * equipment's pages follow the equipment instead (`equipmentRoute`).
 */
async function spaceRoute(slug: string, rest: string, page: SpacePageKind, pathname: string): Promise<Page> {
  const spaces = await loadSpaces()
  if (isForeignSpace(spaces, slug)) return spaceNotFoundPage(pathname, spaces)
  if (spaces !== null) writeLastSpace(slug)
  if (page.page === 'space' || page.page === 'space-delete') return spaceOwnPage(slug, page.page, rest, pathname, spaces)
  return spaceView(slug, page, rest, null, spaces)
}

/**
 * The space page or its delete page (doc/gui/spaces.md): an open instance's
 * one space has neither, so Not Found; a member who asks for the delete page
 * gets the space page, the address replaced.
 */
function spaceOwnPage(slug: string, page: 'space' | 'space-delete', rest: string, pathname: string, spaces: Space[] | null): Page {
  // With the list unreadable, the page says so itself.
  const space = spaces?.find(s => s.slug === slug)
  const screen = space ? spaceScreen(page, space.role) : page
  if (screen === 'not-found') {
    return {
      description: `There is no route for ${pathname}.`,
      title: i18n._('Not Found | OpenMaintenance'),
      view: <AppShell currentPath={pathname} slug={chooseSpace(spaces)} spaces={spaces}><NotFound path={pathname} /></AppShell>,
    }
  }
  if (screen === page) return spaceView(slug, { page }, rest, null, spaces)
  return { ...spaceView(slug, { page: screen }, '/space', null, spaces), replaceUrl: spacePath(slug, '/space') }
}

/**
 * An equipment's page: the equipment decides the space. When it is in another
 * space than the address names (another of the account's, or the address is an
 * old one), the page opens under the equipment's space and the address is
 * replaced. When the equipment cannot be read, the page opens under the slug
 * given and says so itself, unless the slug is not one of the account's
 * spaces: then Space not found, as for any other page of that address.
 */
async function equipmentRoute(slug: string, rest: string, page: SpacePageKind & { page: 'equipment' }, pathname: string): Promise<Page> {
  const [eq, spaces] = await Promise.all([lookUpEquipment(page.id), loadSpaces()])
  if (eq === null && isForeignSpace(spaces, slug)) return spaceNotFoundPage(pathname, spaces)
  const space = eq?.space ?? slug
  if (eq?.space) writeLastSpace(eq.space)
  const view = spaceView(space, page, rest, eq?.name ?? null, spaces)
  return space === slug ? view : { ...view, replaceUrl: spacePath(space, rest) }
}

/**
 * A task's page: the task decides the space, through its equipment, as an
 * equipment's page does (`equipmentRoute`). When the task is in another space
 * than the address names, the page opens under the task's space and the
 * address is replaced. When the task cannot be read, the page opens under the
 * slug given and says so itself ("Not here any more"), unless the slug is not
 * one of the account's spaces: then Space not found, as for any other page of
 * that address.
 */
async function taskRoute(slug: string, rest: string, page: SpacePageKind & { page: 'task' }, pathname: string): Promise<Page> {
  const [task, spaces] = await Promise.all([lookUpTask(page.id), loadSpaces()])
  if (task === null && isForeignSpace(spaces, slug)) return spaceNotFoundPage(pathname, spaces)
  const space = task?.space ?? slug
  if (task?.space) writeLastSpace(task.space)
  const view = spaceView(space, page, rest, task?.name ?? null, spaces)
  return space === slug ? view : { ...view, replaceUrl: spacePath(space, rest) }
}

/**
 * A job's past-work page: the job decides the space, through its equipment,
 * as a task's page does (`taskRoute`). When the job is in another space than
 * the address names, the page opens under the job's space and the address is
 * replaced. When the job cannot be read, the page opens under the slug given
 * and says so itself ("Not here any more"), unless the slug is not one of the
 * account's spaces: then Space not found, as for any other page of that
 * address.
 */
async function interventionRoute(slug: string, rest: string, page: SpacePageKind & { page: 'past-work' }, pathname: string): Promise<Page> {
  const [inv, spaces] = await Promise.all([lookUpIntervention(page.id), loadSpaces()])
  if (inv === null && isForeignSpace(spaces, slug)) return spaceNotFoundPage(pathname, spaces)
  const space = inv?.space ?? slug
  if (inv?.space) writeLastSpace(inv.space)
  const view = spaceView(space, page, rest, inv?.name ?? null, spaces)
  return space === slug ? view : { ...view, replaceUrl: spacePath(space, rest) }
}

/** `/`: opens a space's Dashboard, the address becoming `/s/<slug>/`. */
async function landingRoute(pathname: string): Promise<Page> {
  const spaces = await loadSpaces()
  const landing = landingOf(spaces, readLastSpace())
  if (landing.kind === 'unreadable') return spacesUnreadablePage(pathname)
  if (landing.kind === 'none') return noSpacePage(pathname, spaces)
  const slug = landing.slug
  writeLastSpace(slug)
  return { ...spaceView(slug, { page: 'dashboard' }, '/', null, spaces), replaceUrl: spacePath(slug) }
}

/**
 * An address from before v2.1.0 (`/equipments`, `/equipments/12/edit`): the
 * same page under `/s/<slug>/`, the old address replaced. An equipment's pages
 * use the equipment's space; the others use the space `/` would open.
 */
async function legacyRoute(page: SpacePageKind, pathname: string): Promise<Page> {
  const [eq, spaces] = await Promise.all([page.page === 'equipment' ? lookUpEquipment(page.id) : null, loadSpaces()])
  let slug = eq?.space ?? null
  if (slug === null) {
    const landing = landingOf(spaces, readLastSpace())
    if (landing.kind === 'unreadable') return spacesUnreadablePage(pathname)
    if (landing.kind === 'none') return noSpacePage(pathname, spaces)
    slug = landing.slug
  }
  writeLastSpace(slug)
  return { ...spaceView(slug, page, pathname, eq?.name ?? null, spaces), replaceUrl: spacePath(slug, pathname) }
}

/**
 * The page for a URL, chosen by its pathname. Pages are full page loads (no
 * router), so `entry-client.tsx` calls this once, sets `document.title` to
 * the page's `title`, replaces the address when the page asks, and renders its
 * `view`.
 *
 * A space's pages live under `/s/<slug>/` (lib/spaceAddress.ts): the slug in
 * the address is the page's space, passed to it as a prop. `/` and the
 * addresses from before v2.1.0 open the page under a space's address; Settings
 * and the sign-in pages belong to no space, so their navigation links to the
 * last space used on this device. A path no route matches shows Not Found.
 */
export async function routeToPage(url: string): Promise<Page> {
  const pathname = new URL(url, 'http://localhost').pathname

  if (pathname === '/' || pathname === '') return landingRoute(pathname)

  const inSpace = parseSpaceAddress(pathname)
  if (inSpace) {
    const page = spacePage(inSpace.rest)
    if (page?.page === 'equipment') return equipmentRoute(inSpace.slug, inSpace.rest, page, pathname)
    if (page?.page === 'task') return taskRoute(inSpace.slug, inSpace.rest, page, pathname)
    if (page?.page === 'past-work') return interventionRoute(inSpace.slug, inSpace.rest, page, pathname)
    if (page) return spaceRoute(inSpace.slug, inSpace.rest, page, pathname)
  }

  const legacy = legacySpacePage(pathname)
  if (legacy) return legacyRoute(legacy, pathname)

  if (pathname === '/settings') {
    const spaces = await loadSpaces()
    const slug = chooseSpace(spaces)
    return {
      description: 'App settings',
      title: i18n._('Settings | OpenMaintenance'),
      view: <App currentPath={pathname} slug={slug} spaces={spaces}><SettingsPage slug={slug} /></App>,
    }
  }

  if (pathname === '/settings/password') {
    const spaces = await loadSpaces()
    return {
      description: 'Change your password',
      title: i18n._('Change password | OpenMaintenance'),
      view: <App currentPath={pathname} slug={chooseSpace(spaces)} spaces={spaces}><ChangePasswordPage /></App>,
    }
  }

  if (pathname === '/settings/second-factor') {
    const spaces = await loadSpaces()
    return {
      description: 'Turn the second factor on, or make new recovery codes',
      title: i18n._('Second factor | OpenMaintenance'),
      view: <App currentPath={pathname} slug={chooseSpace(spaces)} spaces={spaces}><SecondFactorPage /></App>,
    }
  }

  if (pathname === '/settings/agents') {
    const spaces = await loadSpaces()
    return {
      description: 'Connect AI agents and revoke their access',
      title: i18n._('AI agents | OpenMaintenance'),
      view: <App currentPath={pathname} slug={chooseSpace(spaces)} spaces={spaces}><AgentsPage /></App>,
    }
  }

  // The sign-in pages bring no navigation: nothing here is for someone who is
  // not signed in yet (doc/gui/sign-in.md).
  if (pathname === '/sign-in') {
    return {
      description: 'Sign in to OpenMaintenance',
      title: i18n._('Sign in | OpenMaintenance'),
      view: <SignInPage />,
    }
  }

  if (pathname === '/set-password') {
    return {
      description: 'Choose a password',
      title: i18n._('Set password | OpenMaintenance'),
      view: <SetPasswordPage />,
    }
  }

  if (pathname === '/invite') {
    return {
      description: 'Join this OpenMaintenance',
      title: i18n._('Invite | OpenMaintenance'),
      view: <InvitePage />,
    }
  }

  // Not Found renders inside the shell, as its own <main> (#184: before React
  // this was a blank page with a page error).
  const spaces = await loadSpaces()
  return {
    description: `There is no route for ${pathname}.`,
    title: i18n._('Not Found | OpenMaintenance'),
    view: <AppShell currentPath={pathname} slug={chooseSpace(spaces)} spaces={spaces}><NotFound path={pathname} /></AppShell>,
  }
}
