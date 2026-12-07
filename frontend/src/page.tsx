import type { ReactNode } from 'react'
import { EquipmentApi } from '@generated/api'
import { App, AppShell } from '@/App'
import { apiConfig } from '@/api/config'
import { NotFound } from '@/components/NotFound'
import type { DetailTab } from '@/lib/equipmentDetail'
import { toEquipmentRow } from '@/lib/rows'
import { ChangePasswordPage } from '@/pages/ChangePasswordPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { EquipmentCorrectHoursPage } from '@/pages/EquipmentCorrectHoursPage'
import { EquipmentDeletePage } from '@/pages/EquipmentDeletePage'
import { EquipmentDetailPage } from '@/pages/EquipmentDetailPage'
import { EquipmentEditPage } from '@/pages/EquipmentEditPage'
import { EquipmentHoursPage } from '@/pages/EquipmentHoursPage'
import { EquipmentsPage } from '@/pages/EquipmentsPage'
import { HistoryPage } from '@/pages/HistoryPage'
import { InvitePage } from '@/pages/InvitePage'
import { SetPasswordPage } from '@/pages/SetPasswordPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { SignInPage } from '@/pages/SignInPage'

export interface Page {
  description: string
  title: string
  view: ReactNode
}

// Equipment detail: Tasks (no segment), or the History, Documents or Info tab.
const equipmentPathRe = /^\/equipments\/(\d+)(?:\/(history|documents|info))?$/
const equipmentEditRe = /^\/equipments\/(\d+)\/edit$/
const equipmentDeleteRe = /^\/equipments\/(\d+)\/delete$/
const equipmentHoursRe = /^\/equipments\/(\d+)\/edit\/hours$/
const equipmentCorrectHoursRe = /^\/equipments\/(\d+)\/edit\/hours\/correct$/

const equipmentApi = new EquipmentApi(apiConfig)

/**
 * The page for a URL, chosen by its pathname. Pages are full page loads (no
 * router), so `entry-client.tsx` calls this once, sets `document.title` to
 * the page's `title` and renders its `view`.
 *
 * Each route parses what it needs from the pathname, passes it to the page as
 * plain, typed props (an id as a number), and wraps the page in `App`, which
 * takes the pathname for the navigation's highlight.
 *
 * The routes are tried in order, and the first that matches wins. A path no
 * route matches shows Not Found.
 */
export async function routeToPage(url: string): Promise<Page> {
  const pathname = new URL(url, 'http://localhost').pathname

  if (pathname === '/' || pathname === '') {
    return {
      description: 'Dashboard — upcoming and overdue maintenance tasks',
      title: 'Dashboard | OpenMaintenance',
      view: <App currentPath={pathname}><DashboardPage /></App>,
    }
  }

  if (pathname === '/equipments') {
    return {
      description: 'All equipments',
      title: 'Equipments | OpenMaintenance',
      view: <App currentPath={pathname}><EquipmentsPage /></App>,
    }
  }

  const correctHoursMatch = pathname.match(equipmentCorrectHoursRe)
  if (correctHoursMatch) {
    return {
      description: 'Correct hour-meter reading',
      title: 'Correct reading | OpenMaintenance',
      view: <App currentPath={pathname}><EquipmentCorrectHoursPage equipmentId={Number(correctHoursMatch[1])} /></App>,
    }
  }

  const hoursMatch = pathname.match(equipmentHoursRe)
  if (hoursMatch) {
    return {
      description: 'Update hour-meter reading',
      title: 'Update hours | OpenMaintenance',
      view: <App currentPath={pathname}><EquipmentHoursPage equipmentId={Number(hoursMatch[1])} /></App>,
    }
  }

  const editMatch = pathname.match(equipmentEditRe)
  if (editMatch) {
    return {
      description: 'Edit equipment',
      title: 'Edit equipment | OpenMaintenance',
      view: <App currentPath={pathname}><EquipmentEditPage equipmentId={Number(editMatch[1])} /></App>,
    }
  }

  const deleteMatch = pathname.match(equipmentDeleteRe)
  if (deleteMatch) {
    return {
      description: 'Delete equipment',
      title: 'Delete equipment | OpenMaintenance',
      view: <App currentPath={pathname}><EquipmentDeletePage equipmentId={Number(deleteMatch[1])} /></App>,
    }
  }

  const detailMatch = pathname.match(equipmentPathRe)
  if (detailMatch) {
    const equipmentId = Number(detailMatch[1])
    // The regex admits only these segments.
    const tab = (detailMatch[2] ?? '') as DetailTab
    // The title names the equipment, so it waits for it, outside React; the
    // page loads its own data in its effect.
    let equipmentName: string | null = null
    try {
      const eq = toEquipmentRow(await equipmentApi.getEquipment({ id: equipmentId }))
      equipmentName = eq.name ?? null
    } catch {
      // The generic title.
    }
    const name = equipmentName ?? `Equipment #${detailMatch[1]}`
    return {
      description: `${name} details`,
      title: `${name} | OpenMaintenance`,
      view: <App currentPath={pathname}><EquipmentDetailPage equipmentId={equipmentId} tab={tab} /></App>,
    }
  }

  if (pathname === '/history') {
    return {
      description: 'Global intervention history',
      title: 'History | OpenMaintenance',
      view: <App currentPath={pathname}><HistoryPage /></App>,
    }
  }

  if (pathname === '/settings') {
    return {
      description: 'App settings',
      title: 'Settings | OpenMaintenance',
      view: <App currentPath={pathname}><SettingsPage /></App>,
    }
  }

  if (pathname === '/settings/password') {
    return {
      description: 'Change your password',
      title: 'Change password | OpenMaintenance',
      view: <App currentPath={pathname}><ChangePasswordPage /></App>,
    }
  }

  // The sign-in pages bring no navigation: nothing here is for someone who is
  // not signed in yet (doc/gui/sign-in.md).
  if (pathname === '/sign-in') {
    return {
      description: 'Sign in to OpenMaintenance',
      title: 'Sign in | OpenMaintenance',
      view: <SignInPage />,
    }
  }

  if (pathname === '/set-password') {
    return {
      description: 'Choose a password',
      title: 'Set password | OpenMaintenance',
      view: <SetPasswordPage />,
    }
  }

  if (pathname === '/invite') {
    return {
      description: 'Join this OpenMaintenance',
      title: 'Invite | OpenMaintenance',
      view: <InvitePage />,
    }
  }

  // Not Found renders inside the shell, as its own <main> (#184: before React
  // this was a blank page with a page error).
  return {
    description: `There is no route for ${pathname}.`,
    title: 'Not Found | OpenMaintenance',
    view: <AppShell currentPath={pathname}><NotFound path={pathname} /></AppShell>,
  }
}
