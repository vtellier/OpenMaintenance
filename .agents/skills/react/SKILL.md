---
name: react
description: Write or change OpenMaintenance frontend code in React (TSX pages, components, hooks). Use for any frontend code change.
---

# React (frontend)

The web UI is plain React 19 in TSX, built by Vite ([ADR 0005](../../../doc/adr/0005-react-web-ui.md)). Nothing else at runtime: no router (every page is a full page load), no state library, no component kit.

Where to look for working code:

- **A page:** Settings is the reference page (`src/pages/SettingsPage.tsx`, with `src/App.tsx`, `src/components/NavBar.tsx` and `UpdateCheck.tsx`): the file layout, the routes and the shell, data loading, the loading states, the three lib call points and the event handlers. Dashboard, Equipments and History (`src/pages/DashboardPage.tsx`, `EquipmentsPage.tsx`, `HistoryPage.tsx`) show [the shared reload](#a-reload-shared-by-the-effect-and-the-handlers) and [Lists](#lists). Equipment detail (`src/pages/EquipmentDetailPage.tsx`) shows [tabs](#tabs), [a file upload and download](#files), an optimistic save, and a page that composes the shared modals with its own.
- **A form:** the equipment pages (`src/pages/EquipmentHoursPage.tsx`, `EquipmentCorrectHoursPage.tsx`, `EquipmentEditPage.tsx`, `EquipmentDeletePage.tsx`) show [Forms](#forms) and the `flash--error` path.
- **A modal:** the shared [Modals](#modals) (`src/components/FullInterventionModal.tsx`, `DeleteInterventionModal.tsx`, `ReadingDoubtModal.tsx`) and a page-only one (`ConfirmTracksModal` in `EquipmentEditPage.tsx`).
- **A shared component:** [the pickers](#pickers) and [a custom element](#custom-elements) (`src/components/IconPicker.tsx`, `GroupPicker.tsx`), and `src/components/HistoryRow.tsx` (History and Equipment detail).

## Quick workflow

1. Find the rules the screen needs in `src/lib/`. A rule that is missing goes there first, with its Vitest test (see [Pages only render](#pages-only-render)).
2. Read the screen's spec in `doc/gui/`.
3. Write the component as a function in a `.tsx` file. Re-read [Gotchas / Pitfalls](#gotchas--pitfalls) first.
4. Route a page in `src/page.tsx` (pathname → title and view).
5. Done when all of these pass from `frontend/`: `pnpm lint`, `pnpm run typecheck`, `pnpm run build`, `pnpm test:unit`, and the Playwright specs that cover the screen (desktop and mobile projects, then `pnpm test:prod` once).

## Where things live

| Path | Holds |
|---|---|
| `src/entry-client.tsx` | Awaits `routeToPage(pathname)`, sets `document.title` and renders the `view` into `#app` under `<StrictMode>`; applies the theme |
| `src/page.tsx` | The route table: pathname → `{ title, description, view }` (see [Routes and the shell](#routes-and-the-shell)) |
| `src/App.tsx` | The shell: `App` (the navigation, then the page in `main.app-content`) and `AppShell` (the navigation only, for Not Found) |
| `src/pages/<Name>Page.tsx` | One component per screen |
| `src/components/<Name>.tsx` | One component per file: components several pages share (modals included), and self-contained parts of a page or the shell (`NavBar`, `UpdateCheck`) |
| `src/hooks/use<Name>.ts` | A hook that two or more components share (`useNewSpace`: the New space dialog and Create your first space; `useEscapeToClose`: the switcher's menu and a member's menu). A hook one component uses stays in that component's file |
| `src/lib/*.ts` | The rules, plain TypeScript with no React import, each with a `*.test.ts` |
| `src/theme.ts`, `src/api/config.ts` | Browser helpers that hold no rule: the theme in `localStorage` and on `<html>`, the API client's base path |
| `src/activateLocale.ts` | Browser helper that holds no rule: loads the language's catalog, activates the locale and sets `<html lang>` |
| `src/download.ts` | Browser helper that holds no rule: hands a Markdown text to the user as a file (the export's fallback) |
| `src/style.css` | The one global stylesheet |
| `generated/api/` | The API client generated from `backend/api/openapi.yaml` (never edit) |

A small piece that only one component renders stays in that component's file, as a module-level function or constant (`themeOptions` in `SettingsPage.tsx`).

## Routes and the shell

- Each route in `page.tsx` matches the pathname, parses what it needs and passes it as plain typed props: `<EquipmentHoursPage slug={slug} equipmentId={page.id} />`. A space's pages live under `/s/<slug>/`: `parseSpaceAddress` splits the slug from the path inside the space, and `spacePage` (both in `lib/spaceAddress.ts`) reads that path into a typed page (`SpacePageKind`). The page gets the slug as a prop and builds its links and calls with it (`spacePath(slug, '/equipments')`). `/` and the addresses from before v2.1.0 open the same page under a space's address: the route's `replaceUrl` makes `entry-client.tsx` replace the address before rendering. Settings and the sign-in pages belong to no space and keep their own paths. A page reads the query string itself, once, through the lib: `useState(() => prefilledReading(window.location.search))`.
- The view is the page inside the shell, `<App currentPath={pathname} slug={chooseSpace(spaces)} spaces={spaces}><SettingsPage /></App>`; `NavBar` highlights the section from `currentPath` (`isActiveSection` in `lib/navigation.ts`).
- Each route gives the page's title and description. `entry-client.tsx` sets `document.title` from the route before rendering; a page leaves the title alone (a `<title>` rendered by a component would sit next to `index.html`'s).
- Every route that shows the navigation awaits `listSpaces` in `routeToPage`, outside React, for the switcher and the current space (`null` when the list cannot be read: the page then says what is wrong). A slug that is none of the account's spaces shows Space not found, in `AppShell`. An equipment route also awaits `getEquipment` there: its name gives the title and description (`Equipment #<id>` when it fails), and its space decides the page's space. The page still loads its own data in its effect.
- Not Found and Space not found (`SpaceNotFound`) bring their own `<main>`, inside `AppShell`: `<AppShell currentPath={pathname} slug={chooseSpace(spaces)} spaces={spaces}><NotFound path={pathname} /></AppShell>`. `main.not-found` sets its own width and padding, so inside the padded `main.app-content` it would sit 16px off-centre on a phone.

## Components and props

- One named export per component, a function in PascalCase. Props are one typed object, destructured: `export function NotFound({ path }: { path: string })`. Name the type `<Name>Props` once it has more than two or three fields.
- API clients are module-level constants, in each file that calls them: `const equipmentApi = new EquipmentApi(apiConfig)`. Two files may each create the same client (`SettingsPage` and `UpdateCheck` both have a `SystemApi`, `EquipmentEditPage` and `GroupPicker` both have a `GroupApi`): a client holds nothing but `apiConfig`, so there is no shared clients module, and a component never takes a client as a prop. A lib flow function still takes the client as an argument, typed as a narrow interface.
- State lives in `useState`, and every change goes through its setter with a new value: `setForm(f => ({ ...f, newHours }))`, `setItems(items => items.filter(i => i.id !== id))`. A mutated object keeps its identity, so React does not re-render.
- Derive what can be derived during render (`const canSave = canUpdateHours(form)`), rather than storing it in a second state.
- Define every component at module level. A component defined inside another is a new type on each render, so React remounts it and the input loses focus and content.

## Pages only render

The rules are what a screen shows, what a form requires and what a save sends. They live in `src/lib/` as plain functions with Vitest tests (`rows`, `dashboard`, `interventions`, `equipmentCard`, `history`, `taskForm`, `taskRow`, `equipmentDetail`, `equipmentDocuments`, `equipmentForm`, `groupForm`, `hoursForm`, `interventionForm`, `navigation`, `backups`, `updateCheck`, …). A page calls them and renders the result; it holds no `if` that decides a rule.

A page imports each function by name and calls the lib at three points:

- **Where the data arrives**, in the effect: it converts the answer once and stores the lib's result. A row goes through its `to…Row` in `lib/rows.ts`; a screen's own shape through its `…Of` function: `setBackups(backupSummaryOf(status))`, `setForm(hoursUpdateFormOf(toEquipmentRow(eq)))`.
- **During render**, for what depends on the state: `updateStatusLine(status)`, `canUpdateHours(form)`.
- **In a handler**, through the lib's flow function, which takes the API client and resolves to what to show: `saveHoursUpdate(form, id, api)` to `null` or the reason it failed, `checkForUpdates(systemApi)` to `{ status, message }`. The lib types the client as a narrow interface (`HoursUpdater`, `UpdateChecker`), so its test passes a fake.

Text the screen chooses between is a rule too, and comes from the lib: `retentionText(keep)` ("Unlimited", "1 backup", "7 backups"), `checkMessageOf(status)`. Fixed text stays in the TSX ("Settings", "Check for updates"). A choice between pieces of markup stays in the page, as the loading and error states do: the Dashboard's due tasks or its caught-up message, the Equipments list or its empty state. When a screen needs a rule that is not in `src/lib/` yet, add it there with its test first, then call it.

## Loading data

Fetch in an effect, never in the component body: the body runs on every render. In development, `<StrictMode>` mounts every component twice (mount, cleanup, mount), so every effect runs twice and its cleanup runs in between. The cleanup must undo what the effect started: abort the request, and ignore any result that arrives after the abort. With the generated client, the first run's request never reaches the network: `BaseAPI.request` awaits before it calls `fetch` (`generated/api/runtime.ts`), so the cleanup has already aborted the signal, and `fetch` is called with it aborted. The Network panel and `page.route` see one GET per endpoint in `pnpm dev`, as in the production build; `window.fetch` is called twice. The rule makes either case safe, so do not rely on the timing.

From `EquipmentHoursPage.tsx` (its `lastUpdated` left out):

```tsx
const [name, setName] = useState('')
const [form, setForm] = useState<HoursUpdateValues>({ currentHours: null, newHours: null })
const [loaded, setLoaded] = useState(false)
const [error, setError] = useState<string | null>(null)

useEffect(() => {
  const controller = new AbortController()
  const { signal } = controller
  async function load() {
    try {
      const eq = toEquipmentRow(await equipmentApi.getEquipment({ id: equipmentId }, { signal }))
      if (signal.aborted) return
      setName(eq.name ?? '')
      setForm(hoursUpdateFormOf(eq))
    } catch (err: unknown) {
      if (signal.aborted) return
      setError(equipmentLoadError(err))
    }
    setLoaded(true)
  }
  load()
  return () => controller.abort()
}, [equipmentId])
```

- Every generated API method takes `RequestInit` as its second argument, so `{ signal }` cancels the request. An aborted request rejects (the client wraps it in a `FetchError`) and logs no console error.
- Check `signal.aborted` after every `await`, before any setter: a response that arrived just before the abort still resolves.
- Each request that loads on its own gets its own effect, in the component that shows its answer: Settings' backup GET in `SettingsPage`, the update-status GET in `UpdateCheck`.
- A reload after a save is an async function the handler awaits, since what follows may need the fresh data; the page-load effect calls the same function with its signal. See [A reload shared by the effect and the handlers](#a-reload-shared-by-the-effect-and-the-handlers).
- A late answer that must not overwrite a newer one is guarded with a `useRef` flag, as `checkStarted` in `UpdateCheck` keeps the page-load update status from overwriting a manual check (#165): an async callback reads the state of the render that created it, so a state flag would be stale.

### Loading and error states

For most pages, a screen renders `<p className="page__empty">Loading...</p>` until loaded and the error in a `flash--error`, inside the page's `section.page`, after what shows from the start. Where one slot shows one of several states, compute that slot into a variable before the `return`:

```tsx
let content: ReactNode
if (!loaded) content = <p className="page__empty">Loading...</p>
else if (loadError) content = <div className="flash flash--error">{loadError}</div>
else content = <DueTaskList blocks={dueTaskBlocks(tasks)} />

return (
  <section className="page">
    <h1>Dashboard</h1>
    {content}
  </section>
)
```

- A boolean flag is named for the state it marks: `loaded` once the data is in, an `-ing` word while a request runs (`loading`, `saving`, `deleting`, `uploading`, `checking`). An error is `string | null`, `null` when there is none (`error`, `loadError`): `{error && <div className="flash flash--error">{error}</div>}`. The one boolean is a space's delete page's `loadError` (its message is fixed); Equipment delete's `loadError` holds the lib's text (`equipmentLoadError`: not found, or failed).
- A section that shows nothing until its data arrives holds the data as `T | null`, with no `loaded` flag: Settings → Backup (`BackupSummary | null`).
- Some loads fail quietly: Settings → Backup shows the lib's fallback (`unknownBackupSummary`), the update status line stays hidden.

### A reload shared by the effect and the handlers

A function declared in the component body is a new function on every render, so an effect that calls it must list it, and `exhaustive-deps` fails `pnpm lint` when it is missing. Wrap the reload in `useCallback` with the values it reads, and make the effect depend on `[reload]`. The Dashboard, Equipments and History pages have one; the example is the Update hours page as if it stayed on the page after a save:

```tsx
const reload = useCallback(async (signal?: AbortSignal) => {
  try {
    const eq = toEquipmentRow(await equipmentApi.getEquipment({ id: equipmentId }, { signal }))
    if (signal?.aborted) return
    setName(eq.name ?? '')
    setForm(hoursUpdateFormOf(eq))
    setError(null)
  } catch (err: unknown) {
    if (signal?.aborted) return
    setError(equipmentLoadError(err))
  }
  setLoaded(true)
}, [equipmentId])

useEffect(() => {
  const controller = new AbortController()
  reload(controller.signal)
  return () => controller.abort()
}, [reload])

async function onSave() {
  if (saving || !canUpdateHours(form)) return
  setSaving(true)
  setError(null)
  const failure = await saveHoursUpdate(form, equipmentId, equipmentApi)
  if (failure === null) await reload()
  else setError(failure)
  setSaving(false)
}
```

- `reload` changes only when `equipmentId` changes, so the effect runs once per page load, and again (aborting the previous request) if the id changes.
- The effect passes its signal; a handler calls `reload()` with none, so its request is not cancelled by the effect's cleanup.
- Under `<StrictMode>` in `pnpm dev`, the effect runs, its cleanup aborts the first request, and it runs again. The generated client aborts that first request before it is sent, so the network shows one GET, as in the production build; if one were sent, the `signal?.aborted` checks would keep its result from any setter.
- List in `useCallback`'s array every prop or state value the function reads; setters are stable and need not be listed. `exhaustive-deps` checks that array too.
- When the handler needs the fresh data after the reload, the reload resolves to it, since the state the handler reads is its render's: History's `reload` resolves to the equipments it loaded (null on failure), and the reading question is checked against them, or against the ones held when the reload failed: `const fresh = await reload()`, then `setQuestion(stillAsked(before, fresh ?? equipments))`.
- Two reloads overlap when a second change is saved before the first one's reload has landed, and the older response can land last. Equipment detail, History, the intervention photos, the Dashboard and the Equipments list count their reloads in a `useRef` (`const call = ++reloads.current`) and sets state only while `call === reloads.current`; its effect's cleanup bumps the count too, so nothing is set once the page is gone (#196, #214). An overtaken reload still resolves to what it loaded, for the handler that awaits it.
- Two reload behaviours look odd and are the app's behaviour all the same, so a refactor keeps them (changing one is its own issue): the Equipments list shows "Loading equipments..." in place of the list on every reload, and the Dashboard, History and Equipment detail never clear a load error once set.

## Event handlers

A handler is a plain function declared in the component body and named `on<Action>` (`onCheck`, `onSave`), or a short inline function when it passes an argument: `onChange={() => chooseTheme(o.value)}`. The function such an inline function calls takes an argument and is named for what it does (`chooseTheme`), not `on…`. `useCallback` is only for a function an effect depends on (the shared reload above).

An async handler runs in this order, as `onCheck` in `UpdateCheck` does:

```tsx
async function onCheck() {
  if (checking) return
  checkStarted.current = true
  setChecking(true)
  setMessage(noCheckMessage)
  const result = await checkForUpdates(systemApi)
  if (result.status) setStatus(result.status)
  setMessage(result.message)
  setChecking(false)
}
```

1. Return at once while the last run is busy (the button is disabled too).
2. Set the busy state and clear the last message or error.
3. `await` the lib's flow function; it catches the failure and resolves to what to show.
4. Set what it resolved to, then clear the busy state.

A change that also lives outside React is made in the handler that sets the state: `chooseTheme` sets `theme`, writes it to `localStorage` and applies it to `<html>` in one go, with no effect watching `theme`.

- An optimistic save (the header's icon, which shows the new one at once and comes back if the save fails) keeps the row before the change, sets the changed copy, `await`s the lib, and sets the kept row back with the error on failure (`changeIcon` in `EquipmentDetailPage.tsx`).
- React clears `e.currentTarget` once the handler returns. An async handler that needs the element after an `await` reads it first: `const input = e.currentTarget` and `Array.from(input.files)`, before `input.value = ''` empties the live `FileList` (`Photos`).

## Lists

- A list mixing two kinds of rows keys each by kind and id: the Equipments list keys a group's section `'group-' + id` and a run of ungrouped cards `'cards-' + <its first equipment's id>`. A layout step, such as grouping consecutive ungrouped cards into one grid, is a lib rule (`listBlocks` in `lib/equipmentGroups.ts`).
- A row's markup that two screens share is a component with the row's variable parts as props: `HistoryRow` takes the `title` and `subtitle` to show, and the optional `reading`, `place` and `by` that only History passes.
- State kept per browser is read once, in `useState`'s initializer, and written by the handler that sets it, through the lib: `useState(readCollapsed)`, then `const next = toggleCollapsed(collapsed, id); setCollapsed(next); writeCollapsed(next)`. Filters (History's equipment and dates) are plain state: not in the URL, not in storage.

## Tabs

Equipment detail's tabs are URLs (`/equipments/:id`, then `/history`, `/documents` and `/info`), and each tab link is a full page load. The tab lives in the URL and nowhere else: no state, no storage.

- The route parses the segment into a typed prop (`tab: DetailTab`, `lib/equipmentDetail.ts`); the lib builds the links (`detailTabs(slug, equipmentId, tab)`: label, `href`, and `className` with `active`).
- The page renders `{tab === 'history' && <HistoryTab … />}` for each tab: one module-level component per tab, in the page's file. The page holds the data and the handlers, and loads everything on every tab (the documents too).

## Files

- **Upload:** a hidden file input inside a `label.btn`, which gives it its accessible name (`getByLabel('+ Upload document')`): `<label className="btn btn--accent">{uploading ? 'Uploading...' : '+ Upload document'}<input type="file" style={{ display: 'none' }} onChange={onUpload} disabled={uploading} /></label>`. The input is uncontrolled. The handler reads `e.currentTarget` and its file before the first `await`, saves through the lib (`uploadDocument`, which resolves to the backend's reason), reloads, then empties `input.value` (see [Event handlers](#event-handlers)). The empty state's second input (`label.upload-inline`) has no `disabled`, and `onUpload` no busy guard.
- **Download:** a plain link, `<a href={f.url} download={f.originalName}>`; none for a file missing on the server.
- A file row is keyed by its stored name, `key={f.name}`: files have no id.

## Forms

Every field is controlled: `value` (or `checked`) from state, `onChange` back into it. React's `onChange` fires on every keystroke, like the native `input` event.

From `EquipmentHoursPage.tsx`:

```tsx
<input
  type="number"
  aria-label="New hours"
  min={String(form.currentHours ?? 0)}
  value={form.newHours == null ? '' : String(form.newHours)}
  onChange={e => setForm({ ...form, newHours: readingFromInput(e.target.value) })}
/>
<button className="btn btn--accent" onClick={onSubmit} disabled={saving || !canUpdateHours(form)}>
  {saving ? 'Saving...' : 'Update hours'}
</button>
```

- Keep the form's values in one state object shaped like the lib's form type, so the lib's `can…` and `save…` functions take it as it is.
- The save handler: set `saving`, clear the error, `await` the lib's `save…`, then on `null` navigate with `window.location.href = …` (full page load), otherwise show the reason and clear `saving`.
- A setter does not change the variable in the current render. Compute the next value into a local, use it, and pass it to the setter.
- `selectEquipment` in `lib/interventionForm.ts` changes the form it is given in place. Call it on a copy, then set the copy: `const next = { ...form }; selectEquipment(next, id, ctx); setForm(next)`.
- A form that is `null` until its data loads renders its fields in a module-level component that takes the loaded form and an `onChange(form)`, so the fields never deal with `null`: `<EditForm form={form} onChange={setForm} … />` in `EquipmentEditPage.tsx`. Inside it, `const set = (fields: Partial<EquipmentEditValues>) => onChange({ ...form, ...fields })` keeps each field's handler short.
- Update hours and Correct reading show the error in place of the form while `error && !name`. That is the app's behaviour; changing it is its own issue. Edit shows the error in place of the form only when the load failed (`!form`), so a refused save never hides what was typed (#348).

## Pickers

`IconPicker` and `GroupPicker` (`src/components/`) are the fields that several forms share: the equipment forms, the detail header and a group's menu.

- A picker takes the value itself and a callback: `<IconPicker current={form.icon} onSelect={icon => set({ icon })} />`, `<GroupPicker slug={slug} groups={groups} current={form.groupId} onSelect={…} onCreated={…} />`. The form's state stays in the page; what only the picker shows (the popover open or not, the "+ New group" form) is the picker's own state.
- `IconPicker`'s `variant` picks the trigger (`'button'` in forms, `'avatar'` in the detail header, `'menuitem'` in a group's menu) and `defaultIcon` what Reset restores (`DEFAULT_GROUP_ICON` for a group).
- A `<select>` is controlled by its `value`, computed during render; never `selected` on an `<option>` (Gotcha 1).
- `GroupPicker`'s select shows "+ New group" while the inline form is open, and the `current` group otherwise: Cancel only closes the form, so the picker shows the group the form will save (#175).
- `GroupPicker` creates the group through `saveNewGroup(form, slug, groupApi)` (`lib/groupForm.ts`), then calls `onCreated(group)` and `onSelect(group.id)`; the page adds the group to its list.

## Custom elements

`IconPicker` renders `<emoji-picker>`, the custom element of `emoji-picker-element`, defined by `import 'emoji-picker-element'`. React 19 supports custom elements (react.dev, "Custom HTML elements"):

- **Attributes or properties.** React sets a prop as a property when the element's class has a property of that name once constructed, and as an attribute otherwise. `data-source` is no property (the property is `dataSource`), so `data-source={picker.dataSource}` is written as the attribute, and the element reads it through `observedAttributes`.
- **Events.** A custom element's `CustomEvent` is listened to with `on` followed by the event's name, its case and dashes kept: `onemoji-click={onEmojiClick}` for `emoji-click`. React adds the listener to the element, and swaps it when the handler changes.
- **Types.** TSX knows no custom tag. Declare it once, in the file of the component that renders it, by augmenting `JSX.IntrinsicElements` in `declare module 'react'` (see `IconPicker.tsx`), and type the event with the library's own type (`EmojiClickEvent` from `emoji-picker-element/shared`).
- **Data offline.** The emoji data of each language is bundled (`emoji-picker-element-data/…/data.json?url`, chosen with the labels in `src/lib/emojiPicker.ts`), so the picker never fetches the default CDN: the suite blocks any request that leaves `localhost`.
- The grid lives in the element's shadow DOM, which `style.css` and the specs do not reach: `style.css` themes it through its CSS variables, and the specs use the Reset button.

## Modals

A modal is rendered only while open: `{question && !isCounterQuestion(question) && <ReadingDoubtModal slug={slug} doubt={question} onKeep={() => setQuestion(null)} />}`. Its state (open or not, and what it is about) belongs to the page that opens it.

- A modal that only one page opens stays in that page's file, as a module-level component (`ConfirmTracksModal` in `EquipmentEditPage.tsx`, the group modals in `EquipmentsPage.tsx`); one that several pages open goes in `src/components/` (`ReadingDoubtModal`, `FullInterventionModal`, `DeleteInterventionModal`).
- A modal opened from a list row holds what it is about in the page, the row or a source: `{deleteTarget && <DeleteInterventionModal intervention={deleteTarget} … />}`, `{formSource && <FullInterventionModal source={formSource} … />}`. A shared modal that saves owns its busy and error state, calls the lib's flow itself and resolves through a callback with what the page needs next: `onSaved(question)` (a `ReadingQuestion | null`: the reading in doubt, or which counter it is on), `onDeleted(doubt)`. The page then closes it, reloads, and asks the reading question. Equipment detail passes `equipmentIdFixed` to `FullInterventionModal` and its one equipment as the equipments (`equipments={[eq]}`).
- The markup: `div.modal-overlay` > `div.modal`, a `h2.modal__title`, and `div.modal__actions`. Give a new modal `role="dialog"`, `aria-modal="true"` and an `aria-label`, and keep these attributes on the modals that have them. Some older modals have none: do not copy those.
- Most overlays close on a click on the overlay itself: `onClick={e => { if (e.target === e.currentTarget) onClose() }}`. The Edit page's "Enable hour-meter tracking?" closes on any click inside it too, the modal's text included, since the click bubbles up to its overlay: `ConfirmTracksModal` keeps that (`onClick={onCancel}` on the overlay). `FullInterventionModal` checks the class (`classList.contains('modal-overlay')`): the photo delete confirmation is an overlay inside it, and a click on that one closes both. Read a modal's overlay handler before changing it: each differs.
- To focus a default button when it opens, use `autoFocus` on it.
- Where a modal's form state lives decides what reopening shows: state inside the modal component is dropped when it closes (it unmounts), state in the page stays. Choose by what the modal must show when it opens again: the Add equipment form keeps what was typed before Cancel, so its state is in `EquipmentsPage`.
- A page-only modal that saves may own its form, busy and error state too, like the shared ones, when they reset on each open: Equipment detail's `TaskFormModal` (Add task and Edit task, prefilled in `useState`'s initializer), `DeleteTaskModal` and `DeleteDocumentModal` save through the lib and call `onSaved()` / `onDeleted()`. The Equipments page keeps its group modals' state in the page.
- A page that opens several modals renders each as a sibling after its content, each behind its own state (`addingTask`, `editTarget`, `deleteTaskTarget`, `formSource`, `question`, …). Equipment detail renders them inside the loaded branch, so a reload that fails hides them with the page.

## The contract with `style.css` and the tests

The class names, the text, the accessible names (`aria-label`, label text, button text) and the roles are a contract: `src/style.css` styles them and the Playwright specs in `frontend/tests/` find elements by them. A change to one changes the others in the same commit.

- A class that depends on state is computed, in the lib when it is a rule (`detailTabs` gives each tab its `className`, with `active`).

## Gotchas / Pitfalls

### 1. React logs a warning as `console.error`, and the suite fails on it

`frontend/tests/fixtures.ts` fails any test that logs a page error or a `console.error`. In development React reports these through `console.error`:

- a list item without a `key`, or two with the same one;
- a controlled input with no `onChange` (use `readOnly`), a `value` of `null` (use `''`), or one that switches between `undefined` and a value;
- `selected` on an `<option>` (set `value` on the `<select>`);
- invalid nesting, such as a `<div>` inside a `<p>`, or an `<a>` inside an `<a>`.

React builds the DOM node by node, so it reports invalid nesting that an HTML parser would have repaired silently. Write the valid structure.

### 2. Keys are the row's id, never its index

A list keyed by index reuses a row by position: after a delete, the next item shows in the deleted row's DOM, with its old local state (#122: a row kept the previous file's Download link). Key every row by its id, and a file, which has none, by its stored name: `{documents.map(f => <div key={f.name} className="doc-row">…</div>)}`.

### 3. JSX drops whitespace that holds a newline

JSX removes whitespace that contains a line break between an element and text, so `<strong>{name}</strong>` on one line followed by text on the next renders with no space between them. Keep text that follows an element on the same line (`<input type="radio" … /> Auto`), or write `{' '}`. A lost space can fail a `toHaveText`, and it shows on screen.

### 4. `false` on an `aria-*` attribute renders `"false"`

React removes a boolean HTML attribute (`disabled={false}`), but writes any `aria-*` or `data-*` value as a string: `aria-busy={false}` renders `aria-busy="false"`. Write `aria-busy={checking ? 'true' : undefined}` where the attribute is absent when false, and `aria-expanded={open}` where the attribute reads `"false"` when closed: React writes a boolean `aria-*` as `"true"` / `"false"`, and the types refuse a plain `string` there.

### 5. Every effect runs twice in development

`<StrictMode>` runs each effect, its cleanup, then the effect again, in `pnpm dev` only. An effect without a cleanup adds two listeners, two timers or two requests (a bare `fetch` called synchronously in the effect does go out twice). Return a cleanup that undoes what the effect did (`removeEventListener`, `clearTimeout`, `controller.abort()`). A page-load GET through the generated client with `{ signal }` is the exception you will see: the first run's request is aborted before it is sent, so a spec that holds or answers "the first request" sees one request in development, as in the production build, and the abort shows only as a rejected promise, never on the network. Run `pnpm test:prod` as well: timing still differs between the two.

### 6. Code in the component body runs on every render

A component's body runs on every render (twice per render in development), so a fetch or a `setTimeout` there runs again and again. Side effects go in `useEffect` or in event handlers. The linter does not catch these.

### 7. A controlled field shows the state, not what was typed

A number field's state is `number | null`: an empty field is `null` in state and `''` on screen (`value={v == null ? '' : String(v)}`, `readingFromInput`), never `0`. When the parsed value differs from what is typed (the task form's intervals), keep the text as typed in state and parse it with the lib rule where the rule is applied.

### 8. `{count && …}` renders `0`

A number on the left of `&&` renders when it is `0`. Write a boolean: `{items.length > 0 && <List … />}`.

### 9. Lint warnings fail `pnpm lint`

`pnpm lint` runs three rules of `eslint-plugin-react-hooks`, `rules-of-hooks`, `exhaustive-deps` and `static-components`, all as errors and with `--max-warnings=0`, so any one fails CI. `static-components` catches a component defined inside another component, whose state resets on every render because each render makes it a new component; define it at module level and pass what it needs as props. The plugin's other rules, backed by the React Compiler, stay off (ADR 0005, checked in #157): `set-state-in-effect` rejects the shared reload. Fix the dependencies rather than silence the rule; when a rule must be turned off for one line, the `eslint-disable-next-line` comment gives the reason.

## References

- React docs: https://react.dev/learn ("Synchronizing with Effects", "You Might Not Need an Effect", "Keeping Components Pure")
- The hooks rules: https://react.dev/reference/eslint-plugin-react-hooks
- The Playwright skill, for the suite and its fixture: [`.agents/skills/non-regression-test/SKILL.md`](../non-regression-test/SKILL.md)

## Internationalization (i18n) with Lingui

OpenMaintenance uses [Lingui 6](https://lingui.dev) with Vite's native macro transform for translations. English is the source language; French and Spanish are in PO catalogs. **All user-facing text must be translatable.**

### Adding translatable text

#### In JSX (components and pages)

Use the `<Trans>` macro from `@lingui/react/macro` for JSX content:

```tsx
import { Trans } from '@lingui/react/macro'

// Simple text
<h1><Trans>Dashboard</Trans></h1>

// With placeholders (ICU MessageFormat)
<p><Trans>Hello, {name}!</Trans></p>

// With explicit plural forms
<p>
  <Trans>{count, plural, one {{amount} item} other {{amount} items}}</Trans>
</p>
```

#### In plain TypeScript/JavaScript

Use `i18n._()` from `@lingui/core` for non-JSX strings:

```ts
import { i18n } from '@lingui/core'

// Simple message
const title = i18n._('Delete equipment')

// With placeholders
const message = i18n._('Delete {0}?', { 0: equipmentName })
```

#### In lib modules

For rules in `src/lib/`, use `i18n._()`:

```ts
import { i18n } from '@lingui/core'

export function equipmentLoadError(err: unknown): string {
  return i18n._('Failed to load equipment: {0}', { 0: String(err) })
}
```

### Numbers and dates in messages

Every number, date, hour and file size comes from `@/lib/locale`, passed to the message as a value. Never write `#` in a plural: Lingui formats it with `i18n.locale` itself, which skips the rule for a pair `Intl` does not know (French with the United States would read "12 500" where the rest of the screen reads "12,500"). Pass the formatted count as `{amount}`; in `lib/durationText.ts`, `counted()` gives both `count` and `amount`:

```ts
i18n._('{count, plural, one {{amount} day ago} other {{amount} days ago}}', counted(days))
```

### Extracting and updating translations

After adding or changing messages:

```bash
cd frontend
pnpm lingui:extract   # Extract messages from source to src/locales/{locale}/messages.po
pnpm lingui:compile   # Compile PO catalogs to TypeScript for runtime
pnpm lingui:check     # Verify catalogs are in sync with code (runs in CI)
```

The extractor writes English source messages to `src/locales/en/messages.po` and preserves translations in `fr/messages.po` and `es/messages.po`.

### Catalog structure

```
frontend/src/locales/
├── en/
│   └── messages.po    # Source language (English), auto-updated
├── fr/
│   └── messages.po    # French translations
└── es/
    └── messages.po    # Spanish translations
```

### ICU MessageFormat

Lingui uses [ICU MessageFormat](https://formatjs.io/docs/core-concepts/icu-syntax/) for plurals and selectors:

- **Plurals:** `{count, plural, one {{amount} item} other {{amount} items}}`, with `amount` the formatted count: never `#`
- **Select:** `{gender, select, male {He} female {She} other {They}}`

French and Spanish require a third plural form "many" for millions.

### Adding context for translators

Use `/* lingui-set */` directives:

```tsx
// lingui-set context="equipment" comment="Equipment detail page headings"
import { Trans } from '@lingui/react/macro'

<h1><Trans>Equipment details</Trans></h1>
```

### Important rules

1. **Never concatenate strings** — each sentence must be one translatable unit:
   ```tsx
   // ❌ Bad: "Save " + name
   // ✅ Good: <Trans>Save {name}</Trans>
   ```

2. **Never embed HTML in messages** — use React components:
   ```tsx
   // ❌ Bad: i18n._('Click <strong>here</strong>')
   // ✅ Good: <Trans>Click <strong>here</strong></Trans>
   ```

3. **Use explicit IDs for messages referenced by tests**

4. **Run `pnpm lingui:check` before committing** — CI fails if catalogs are out of sync

### Testing i18n

Unit tests test i18n-aware functions through their public API. The Playwright configs (`playwright.config.ts`, `playwright.sign-in.config.ts`) set the browser language to `en-US`; a spec picks another one with `test.use({ locale })`.

### References

- [Lingui installation guide](https://lingui.dev/installation)
- [ICU MessageFormat guide](https://lingui.dev/guides/message-format)
- [Message extraction](https://lingui.dev/guides/message-extraction)
