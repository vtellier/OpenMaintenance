/**
 * The page for an address under `/s/<slug>/` whose slug is not one of the
 * account's spaces (doc/gui/spaces.md, "Space not found"). Like Not Found, its
 * root is the page's `<main>`, so it sits in `AppShell`.
 */
export function SpaceNotFound() {
  return (
    <main className="not-found">
      <h1>Space not found.</h1>
      <p>This space does not exist, or you are not a member of it.</p>
      <a className="btn btn--accent" href="/">Go to my spaces</a>
    </main>
  )
}
