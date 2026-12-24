interface PageLoadingProps {
  /** The page's title, shown while its content loads. */
  title: string
  /** How many grey shapes of the content show. */
  shapes?: number
}

/**
 * The loading state of the new look (doc/gui/design.md, "Layout"): while a
 * page loads, its title and grey shapes of its content show, never a blank
 * page.
 */
export function PageLoading({ title, shapes = 3 }: PageLoadingProps) {
  return (
    <section className="page-loading" aria-busy="true">
      <h1 className="page-loading__title">{title}</h1>
      <div className="page-loading__shapes" aria-hidden="true">
        {Array.from({ length: shapes }, (_, i) => (
          <div key={i} className="skeleton page-loading__shape" />
        ))}
      </div>
    </section>
  )
}
