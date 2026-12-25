# Sign-in, Set-password and Invite Pages

These pages appear only on an instance with accounts ([accounts.md](../accounts.md)). None of them shows the navbar or the tab bar.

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

- **When it opens**: a **read** (`GET`) that answers `401` loads `/sign-in?next=<path and query of the current page>`. A `401` to a **write** (any other method) does not: the page is kept, and the call fails ([Signed out from elsewhere](#signed-out-from-elsewhere)). A read that is a step of a save counts as part of the write: the tasks the edit form of an equipment reads before turning the hour meter on or off, what Log work reloads after a save or an Undo, and each job's photos, which its **Try again** reads before sending what is missing.
- **The guard**: a `401` that comes while the browser is on `/sign-in`, `/set-password` or `/invite` (any query or sub-path) does not redirect, and a `next` that names one of those pages is ignored (the page goes to `/`). So the pages that sign in never send the browser to themselves.
- **Fields**:
  - **Username**: `autocomplete="username"`; no autocapitalise or autocorrect on phones.
  - **Password**: `autocomplete="current-password"`, with a button that shows or hides it.
- **Submitting**: Enter submits. While the request runs, **Sign in** is disabled and reads "Signing in…".
- **Outcomes**:

  | Answer | What happens |
  |---|---|
  | `204` | Loads `next`, if it is a path on this site (starts with `/`, not `//`); otherwise `/`. |
  | `200`, `second_factor: true` | Shows the [code step](#code-step). |
  | `401` | "Wrong username or password." The password field is cleared. |
  | `429` | "Too many attempts. Try again in N minutes." N comes from `Retry-After`, rounded up (so "1 minute" when too many password checks are queued). |
  | `403` | "Use HTTPS to sign in: your password would cross the network unencrypted." |
  | No answer | "⚠ Could not reach the OpenMaintenance server." |

- **Not needed**: on an open instance, or when already signed in, the page goes straight to `next`, or to `/`.
- **No "Forgot password" link**: a line under the button says to ask the person who runs the instance ([accounts.md](../accounts.md#server-commands)).

### Code step

For an account with a [second factor](../accounts.md#second-factor-236), after the password. Same page, same address (`next` is kept).

```
+--------------------------------------+
|            OpenMaintenance           |
|                                      |
|  Enter the 6-digit code from your    |
|  authenticator app.                  |
|                                      |
|  Code      [ 123456             ]    |
|  Lost your phone? Enter one of your  |
|  recovery codes instead.             |
|                                      |
|            [   Verify   ]            |
|                                      |
|  ⚠ Wrong code.                       |
|                                      |
|  ← Back                              |
+--------------------------------------+
```

- **Field**: **Code**, `autocomplete="one-time-code"`, focused. No `inputmode="numeric"`, since a recovery code has letters; no autocapitalise or autocorrect on phones. Spaces and dashes are kept and sent: the server ignores them.
- **The hint** under the field reads "Lost your phone? Enter one of your recovery codes instead. If you have none left, ask the person who runs this OpenMaintenance."
- **Submitting** (`POST /api/session/second-factor`): Enter submits. While it runs, **Verify** is disabled and reads "Checking…".

  | Answer | What happens |
  |---|---|
  | `204` | Loads `next`, as after the password. |
  | `400`, `code: "wrong_code"` | "Wrong code. If you just used a code, wait for the next one." The field is cleared. |
  | `401` | Back to the password step, with "The code step expired. Sign in again." (5 minutes passed, or 5 wrong codes). The username stays. |
  | `429` | "Too many attempts. Try again in N minutes." |
  | No answer | "⚠ Could not reach the OpenMaintenance server." |

- **← Back** returns to the password step, with the username filled in. The pending session is left to expire.
- **Reloading the page** shows the password step: the pending session does not count as signed in.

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
  - On success, the browser is signed in and loads Home (`/`).
  - **On success, for an account with a [second factor](../accounts.md#set-password-links-and-resets)**, the browser is not signed in. The page shows "Password saved. Sign in with it and a code from your app." with a **Sign in** button, which opens the sign-in page with the username filled in.

## Invite page (`/invite#<token>`)

Two kinds of invite open this page ([spaces.md — Invites into a space](../spaces.md#invites-into-a-space)):

- **the admin's**, which creates an account in no space;
- **an owner's, into a space**, which creates an account in that space, or adds the space to an account the person already has.

```
+--------------------------------------+
|            OpenMaintenance           |
|                                      |
|  You are invited to join Our boat.   |
|                                      |
|  Username      [ bob            ]    |
|  3 to 32 characters: a–z, 0–9, . _ - |
|  Password      [ ●●●●●●●●●●●●   ] 👁 |
|  Repeat        [ ●●●●●●●●●●●●   ]    |
|  At least 12 characters.             |
|                                      |
|        [ Create account ]            |
|                                      |
|  I already have an account           |
+--------------------------------------+
```

- **On load**, the page reads the token after `#` and looks it up (`POST /api/invite/lookup`). A `space_name` in the answer makes it an invite into a space.
- **An expired, used or cancelled invite** shows only "This invite has expired or was already used. Ask the person who sent it for a new one.", with no form.
- **The heading** reads "You are invited to this OpenMaintenance." for the admin's invite, and "You are invited to join **Our boat**." for an invite into a space.
- The 401 guard of the sign-in page covers `/invite` too.

### Create account

The form above, for both kinds, when no one is signed in.

- **Fields**:
  - **Username**: `autocomplete="username"`; no autocapitalise or autocorrect on phones. Capitals are accepted; the account is stored in lower case, as with `account add`.
  - **Password** and **Repeat**: `autocomplete="new-password"`.
- **Create account** (`POST /api/invite`): the browser checks the username's characters and length (whatever the case), and that the passwords match and are at least 12 characters long. The server checks every rule.

  | Answer | What happens |
  |---|---|
  | `204` | Loads `/`, signed in. For an invite into a space, that is the space's Home; for the admin's, [Create your first space](./spaces.md#create-your-first-space). |
  | `400`, `code: "username_taken"` | "This username is taken." under the username. |
  | `400` | Its reason, under the fields. |
  | `404` | The expired-invite text above. |
  | `429` | "Too many attempts. Try again in N minutes." |
  | `403` | "Use HTTPS: your password would cross the network unencrypted." |
  | No answer | "⚠ Could not reach the OpenMaintenance server." |

### I already have an account

An invite into a space only. The link under the form switches it to the sign-in page's fields, **Username** and **Password**, and a **Sign in and join** button. **Create an account instead** switches back.

- **Sign in and join** signs in (`POST /api/session`), then [joins](#joining). The token stays in this page.
- **An account with a second factor** gets the [code step](#code-step) in place of the fields, then joins once the code is right.
- **Signing in** answers as on the [sign-in page](#sign-in-page-sign-in): wrong username or password, `429`, `403`, no answer.
- **When the join fails after signing in**, the account stays signed in, and the page shows the join's answer.

### Signed in

When this browser is already signed in:

- **The admin's invite** creates an account, so the page shows "You are signed in as alice. Sign out to use this invite." with a **Sign out** button, which signs out and shows the form.
- **An invite into a space** shows "You are signed in as alice.", then **Join Our boat**, which [joins](#joining). Under it, **Not you? Sign out** signs out and shows the form.

### Joining

`POST /api/invite/join` with the token:

| Answer | What happens |
|---|---|
| `200` | Loads the space's Home (`/s/<slug>/`). |
| `409`, `code: "already_member"` | "You are already a member of Our boat.", with **Open Our boat** (`/s/<slug>/`). The invite stays valid for someone else. |
| `404` | The expired-invite text above. |
| `429` | "Too many attempts. Try again in N minutes." |
| No answer | "⚠ Could not reach the OpenMaintenance server." |

## Signed out from elsewhere

A session can end away from this browser: the password was changed on another device, the second factor was turned on from another device, the operator removed the second factor, the operator or an admin reset the password, an admin removed the account, or 90 days passed without use. The next API call then answers `401`.

- **On a read**, the UI loads the sign-in page with `next`, as above.
- **On a write** (saving a form, deleting, uploading a file), the page stays. A form unlocks with everything as typed, and where the failure shows it says "You are signed out. Sign in in another tab, then save again." Saving again after signing in in another tab of the same browser saves it.
