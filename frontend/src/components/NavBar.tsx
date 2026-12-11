import type { Space } from '@generated/api/models/Space'
import { SpaceSwitcher } from '@/components/SpaceSwitcher'
import { navSections } from '@/lib/navigation'
import { showSwitcher } from '@/lib/spaces'

const active = (isActive: boolean) => isActive ? ' active' : ''

interface NavBarProps {
  /** The page's pathname, for the highlight. */
  currentPath: string
  /** The current space, which Dashboard, Equipments and History open; null for an account in none. */
  slug: string | null
  /** The account's spaces; null when the list could not be read. The switcher shows from two on. */
  spaces: ReadonlyArray<Space> | null
}

/**
 * The app's navigation, both versions: the top navbar (1024 px and wider)
 * and the bottom tab bar (narrower: phones, portrait tablets). `style.css`
 * shows one or the other by the viewport's width, and highlights the section
 * of `currentPath`.
 */
export function NavBar({ currentPath, slug, spaces }: NavBarProps) {
  const sections = navSections(slug, currentPath)
  const switcher = spaces !== null && showSwitcher(spaces)
    ? <SpaceSwitcher spaces={spaces} currentSlug={slug} currentPath={currentPath} />
    : null
  return (
    <div>
      {switcher && <div className="spacebar-mobile">{switcher}</div>}
      <nav className="navbar-desktop">
        <a href="/" className="navbar__brand">OpenMaintenance</a>
        {switcher}
        <div className="navbar__links">
          {sections.map(s => (
            <a key={s.label} href={s.href} className={'navbar__link' + active(s.active)}>{s.label}</a>
          ))}
        </div>
      </nav>
      <nav className="navbar-mobile">
        {sections.map(s => (
          <a key={s.label} href={s.href} className={'tabbar__tab' + active(s.active)}>
            <span className="tabbar__icon">{s.icon}</span>
            <span className="tabbar__label">{s.label}</span>
          </a>
        ))}
      </nav>
    </div>
  )
}
