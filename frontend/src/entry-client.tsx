import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { routeToPage } from '@/page'
import { getStoredTheme, applyTheme } from '@/theme'
import '@/style.css'

const page = await routeToPage(window.location.pathname)
document.title = page.title
// An address that moved (`/`, an old bookmark, an equipment in another space)
// is replaced, so Back does not return to it.
if (page.replaceUrl !== undefined) {
  window.history.replaceState(window.history.state, '', page.replaceUrl + window.location.search + window.location.hash)
}
createRoot(document.getElementById('app')!).render(<StrictMode>{page.view}</StrictMode>)

applyTheme(getStoredTheme())
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (getStoredTheme() === 'auto') applyTheme('auto')
})
