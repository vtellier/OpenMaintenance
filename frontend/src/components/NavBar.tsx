import { navSections } from '@/lib/navigation'

const active = (isActive: boolean) => isActive ? ' active' : ''

interface NavBarProps {
  /** The page's pathname, for the highlight. */
  currentPath: string
  /** The current space, which Dashboard, Equipments and History open; null for an account in none. */
  slug: string | null
}

/**
 * The app's navigation, both versions: the top navbar (desktop and tablet)
 * and the bottom tab bar (phone). `style.css` shows one or the other by the
 * viewport's width, and highlights the section of `currentPath`.
 */
export function NavBar({ currentPath, slug }: NavBarProps) {
  const sections = navSections(slug, currentPath)
  return (
    <div>
      <nav className="navbar-desktop">
        <a href="/" className="navbar__brand">OpenMaintenance</a>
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
