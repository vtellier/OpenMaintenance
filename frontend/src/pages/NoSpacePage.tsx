/**
 * What `/` shows an account that is in no space, until Create your first
 * space (doc/gui/spaces.md) replaces it. It keeps the Dashboard's heading.
 */
export function NoSpacePage() {
  return (
    <section className="page">
      <h1>Dashboard</h1>
      <p className="page__empty">You are not in any space yet. A space holds equipments and their maintenance, shared with the people you invite.</p>
    </section>
  )
}
