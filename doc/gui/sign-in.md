# Sign-in, Set-password and Invite Pages

These pages appear only on an instance with accounts ([accounts.md](../accounts.md)). Neither page shows the navbar or the tab bar.

## Sign-in page (`/sign-in`)

```
+--------------------------------------+
|            OpenMaintenance           |
|                                      |
|  Username  [ alice              ]    |
|  Password  [ ●●●●●●●●●●●●       ] 👁 |
|                                      |
|            [   Sign in   ]           |
|                                      |
|  ⚠ Wrong username or password.       |
|                                      |
|  Forgot your password? Ask the       |
|  person who runs this OpenMaintenance.|
+--------------------------------------+
```

- **When it opens**: any API call that answers `401` loads `/sign-in?next=<path and query of the current page>`. The sign-in request's own `401` (wrong credentials) does not.
- **The guard**: a `401` that comes while the browser is on `/sign-in`, `/set-password` or `/invite` (any query or sub-path) does not redirect, and a `next` that names one of those pages is ignored (the page goes to `/`). So the pages that sign in never send the browser to themselves.
- **Fields**:
  - **Username**: `autocomplete="username"`; no autocapitalise or autocorrect on phones.
  - **Password**: `autocomplete="current-password"`, with a button that shows or hides it.
- **Submitting**: Enter submits. While the request runs, **Sign in** is disabled and reads "Signing in…".
- **Outcomes**:

  | Answer | What happens |
  |---|---|
  | `204` | Loads `next`, if it is a path on this site (starts with `/`, not `//`); otherwise `/`. |
  | `401` | "Wrong username or password." The password field is cleared. |
  | `429` | "Too many attempts. Try again in N minutes." N comes from `Retry-After`, rounded up (so "1 minute" when too many password checks are queued). |
  | `403` | "Use HTTPS to sign in: your password would cross the network unencrypted." |
  | No answer | "⚠ Could not reach the OpenMaintenance server." |

- **Not needed**: on an open instance, or when already signed in, the page goes straight to `next`, or to `/`.
- **No "Forgot password" link**: a line under the button says to ask the person who runs the instance ([accounts.md](../accounts.md#server-commands)).

## Set-password page (`/set-password#<token>`)

```
+--------------------------------------+
|            OpenMaintenance           |
|                                      |
|  Choose a password for alice         |
|                                      |
|  New password  [ ●●●●●●●●●●●●   ] 👁 |
|  Repeat        [ ●●●●●●●●●●●●   ]    |
|  At least 12 characters.             |
|                                      |
|            [   Save   ]              |
+--------------------------------------+
```

- **On load**, the page reads the token after `#` and looks it up (`POST /api/set-password/lookup`).
- **An expired, used or cancelled link** shows only "This link has expired or was already used. Ask the person who runs this OpenMaintenance for a new one.", with no form.
- **Fields**:
  - **New password** and **Repeat**: `autocomplete="new-password"`, so password managers offer to generate one and save it.
  - A hidden username field holds the account's username, so the password manager saves it under the right account.
- **Save**:
  - The browser first checks that the two fields match and are at least 12 characters long.
  - The server then checks every rule ([accounts.md](../accounts.md#password-rules)) and gives the reason when one fails, shown under the fields.
  - On success, the browser is signed in and loads the Dashboard (`/`).

## Invite page (`/invite#<token>`)

```
+--------------------------------------+
|            OpenMaintenance           |
|                                      |
|  You are invited to this             |
|  OpenMaintenance.                    |
|                                      |
|  Username      [ bob            ]    |
|  3 to 32 characters: a–z, 0–9, . _ - |
|  Password      [ ●●●●●●●●●●●●   ] 👁 |
|  Repeat        [ ●●●●●●●●●●●●   ]    |
|  At least 12 characters.             |
|                                      |
|        [ Create account ]            |
+--------------------------------------+
```

- **On load**, the page reads the token after `#` and looks it up (`POST /api/invite/lookup`).
- **An expired, used or cancelled invite** shows only "This invite has expired or was already used. Ask the person who sent it for a new one.", with no form.
- **Already signed in** in this browser: the page shows "You are signed in as alice. Sign out to use this invite." with a **Sign out** button, which signs out and shows the form.
- **Fields**:
  - **Username**: `autocomplete="username"`; no autocapitalise or autocorrect on phones. Capitals are accepted; the account is stored in lower case, as with `account add`.
  - **Password** and **Repeat**: `autocomplete="new-password"`.
- **Create account**: the browser checks the username's characters and length (whatever the case), and that the passwords match and are at least 12 characters long. The server checks every rule.

  | Answer | What happens |
  |---|---|
  | `204` | Loads the Dashboard (`/`), signed in. |
  | `400`, `code: "username_taken"` | "This username is taken." under the username. |
  | `400` | Its reason, under the fields. |
  | `404` | The expired-invite text above. |
  | `429` | "Too many attempts. Try again in N minutes." |
  | `403` | "Use HTTPS: your password would cross the network unencrypted." |
  | No answer | "⚠ Could not reach the OpenMaintenance server." |

- The 401 guard of the sign-in page covers `/invite` too.

## Signed out from elsewhere

A session can end away from this browser: the password was changed on another device, the operator or an admin reset the password, an admin removed the account, or 90 days passed without use. The next API call then answers `401`, and the UI loads the sign-in page with `next`, as above. A form being filled in at that moment is lost.
