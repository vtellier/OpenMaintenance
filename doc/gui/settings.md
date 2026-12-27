# Settings

App-wide settings, from the top bar on a computer and from the gear on Home on a phone. Kept intentionally short — OpenMaintenance is minimalist.

## Sections

### Spaces

Shown first, to a signed-in account; not on an open instance ([spaces.md](../spaces.md)).

- **The account's spaces**, by name, each with "owner" or "member". Each opens its [space page](./spaces.md#space-page-sslugspace).
- **+ New space** opens the [New space dialog](./spaces.md#new-space).
- **An account in no space** reads "You are not in any space yet.", above **+ New space**.

This is how an account in one space reaches its space's page: the switcher shows only from two spaces on ([navigation.md](./navigation.md#the-space-switcher)).

### Account

Shown after Spaces. Its content depends on whether the instance has accounts ([accounts.md](../accounts.md)).

**Signed in:**

- "Signed in as **alice**", followed by " · admin" for an admin.
- **Change password**: opens the [Change password page](#change-password-page).
- **Second factor**: "Off", or "On · N recovery codes left" ("On · no recovery codes left" in the warning style, and the count in the warning style from 3 down). A button opens the [Second factor page](#second-factor-page): **Turn on second factor** when it is off, **Recovery codes** when it is on.
- **AI agents**: opens the [AI agents page](#ai-agents-page).
- **Sign out**: ends this session (`DELETE /api/session`) and loads the sign-in page. No confirmation.

**Open instance:**

- A note: "Anyone who can reach this app can use it. To require sign-in, create an account on the server: `openmaintenance account add <name> --admin`."
- A second one: "AI agents, such as Claude or Mistral, need an account to connect."

### Appearance
- **Theme**: Auto (follow system) / Light / Dark. Default: Auto.
- **Show the tour**: opens Home and plays the [tour](./dashboard.md#tour) of the main features again.

### Localisation

**Not built yet.** The app is in English, dates read "24 Apr 2027" ([design.md](./design.md#dates-and-numbers)) and numbers follow the browser; only the [report](./report.md) has a language picker. The section will hold:

All locale settings are independent — changing the language does not change the date format, and vice versa. See [localisation.md](../localisation.md) for detection logic, persistence keys, and the full list of translatable strings.

- **Language**: English / French / Spanish / German. Seeded from browser locale on first launch.
- **Date format**: DD/MM/YYYY · MM/DD/YYYY · YYYY-MM-DD. Seeded from language default on first launch.
- **Time format**: 24-hour · 12-hour. Seeded from language default on first launch.
- **First day of week**: Monday · Sunday. Seeded from language default on first launch.
- **Number format**: 1,234.5 · 1.234,5 · 1 234,5. Seeded from language default on first launch.

Changes take effect immediately without a page reload.

### About
- App name and version.
- Update status line, loaded asynchronously from `GET /api/update-status` and refreshed by **Check for updates**:
  - **Update available**: "⬆ vX.Y.Z available — [Release notes ↗]" (link opens `release_url` in new tab)
  - **Up to date**: "✓ Up to date (vX.Y.Z)", where vX.Y.Z is the running version (`current_version`)
  - **No successful check yet** (pending or failed): nothing shown. The startup check fails silently; only a manual check reports errors.
- **Check for updates** button, always shown below the status line. It asks the backend to query GitHub right away (`POST /api/update-status/check`) instead of relying on the startup check.
  - While the check runs, the button is disabled and reads "Checking…".
  - When it ends, a short message appears next to the button, and the status line shows the new result:

    | Outcome | Message |
    |---|---|
    | GitHub answered | "Checked just now." |
    | Previous check ended less than a minute ago (`cached: true`), so GitHub was not queried again | "Already checked less than a minute ago." |
    | GitHub could not be reached (`error: unreachable`) | "⚠ Could not reach GitHub. Is the server offline?" |
    | GitHub's API rate limit is reached (`error: rate_limited`) | "⚠ GitHub's rate limit is reached. Try again later." |
    | GitHub answered with an error or an unreadable body (`error: unexpected_response`) | "⚠ GitHub sent an unexpected response. Try again later." |
    | The OpenMaintenance server itself did not answer | "⚠ Could not reach the OpenMaintenance server." |

  - A failed check leaves the status line on the last successful result. When the reused result (`cached: true`) is a failure, the failure message is shown.
- Link to the project repository.
- License.

#### How the update check works

The backend, not the browser, asks GitHub for the latest release (`GET https://api.github.com/repos/vtellier/OpenMaintenance/releases/latest`) and keeps the result in memory.

- It checks once at startup, then only when someone clicks **Check for updates**.
- GitHub allows 60 unauthenticated requests per hour per IP address. To stay well under that:
  - Clicks that arrive while a check is running wait for that check and share its result.
  - A click less than 60 seconds after the previous check ended (successful or not) does not query GitHub. It returns the previous result with `cached: true`.
- Every check records when it ended (`checked_at`). A failed check also records why (`error`) and keeps `latest_version` and `release_url` from the last successful check.

### Instance

Shown to admins, and to everyone on an open instance ([accounts.md — Admins](../accounts.md#admins-226)). An account that is not an admin never sees it. On an open instance it holds only Backup; update notices stay in About.

#### Accounts

Signed in as an admin only.

- **A list of every account**, by username: " · admin" for an admin, "Created YYYY-MM-DD" (the day it was created, as the invites' "created YYYY-MM-DD"), "Last seen today", "yesterday" or "N days ago" (or "Never"), and "Password not chosen yet" when it is empty. The admin's own row reads "(you)" and has no actions.
- **" · second factor"** after the username when the account has one on. There is no action on it: removing it is a server command ([accounts.md](../accounts.md#server-commands)).
- **Actions on another account**, in a menu (⋯) on its row:
  - **Make admin**: a confirmation, "Make bob an admin? An admin manages every account, invites people and sees the backups."
  - **Remove admin**: applied at once, no confirmation.
  - **Reset password**: a confirmation says "This signs alice out everywhere, and the current password stops working. You will get a link to send to alice." Then a dialog shows the link (`<this address>/set-password#<token>`) with a **Copy** button and "Valid for 24 hours, once."
  - **Remove**: a confirmation, "Remove alice? The account is signed out everywhere and can no longer sign in. The data stays.", with **Remove** in the danger style.
- **The last admin**: the `409` message "The instance needs at least one admin." is shown under the list.
- **The last owner of a space**: Remove's `409` message, "This account is the last owner of a space.", is shown under the list ([spaces.md — Removing an account](../spaces.md#removing-an-account)).

#### Invites

Signed in as an admin only.

- **Create invite** shows a dialog with the link (`<this address>/invite#<token>`), a **Copy** button and "Valid for 7 days, once. Anyone with this link can create an account. It joins no space: to share a space, invite from the space's page."
- **Pending invites**: created by (or "a removed account"), created at, expires (relative date), each with **Cancel**, no confirmation. "No pending invites." when the list is empty.
- The token is shown only in the dialog, once: the server keeps only its hash.

#### Backup

Read-only — shows the current backup configuration and lists existing backup files.

- **Status**: Enabled / Disabled (reflects the `backup.enabled` config value)
- **Backup directory**: Absolute path where backup files are stored. A long path wraps inside the section, so the page is never wider than a phone screen
- **Retention**: How many backups are kept (0 = unlimited)
- **Backup files**: Table listing existing backups with name, size, and creation date (newest first). Backups are `.tar.gz` archives holding the database and the attached files; legacy `.bak` files left by older releases (database only) are listed too until rotation removes them. See [configuration.md — Backups](../configuration.md#backups). Shows "No backups yet" when the list is empty. Hidden when backup is disabled.

#### Updates

The update status line and **Check for updates** of [About](#about) are shown only to admins and on an open instance. Other accounts see the version, the repository link and the license.

## Change password page

Path `/settings/password`. Shown only when signed in. Without a session, the sign-in page opens, as for any page; on an open instance, the page goes back to Settings.

- **← Back** returns to Settings.
- **Fields**:
  - **Current password**: `autocomplete="current-password"`.
  - **New password** and **Repeat**: `autocomplete="new-password"`, with a hint: "At least 12 characters."
- **Before Save**, under the fields: "Changing your password also ends the access of your connected AI agents." It removes every [access token](../mcp.md#how-a-token-ends) of the account.
- **Save** sends `PUT /api/account/password`.

  | Outcome | What happens |
  |---|---|
  | Success | Back to Settings, with "Password changed. Your other devices are signed out." |
  | Wrong current password (`400`, `code: "wrong_current_password"`) | "The current password is wrong." The field is cleared. |
  | Too many wrong attempts, or too many password checks at once (`429`) | "Too many attempts. Try again in N minutes." |
  | A rule fails (`400`) | Its reason, under the fields. |
  | Plain HTTP from a public address (`403`) | "Use HTTPS: your password would cross the network unencrypted." |

## Second factor page

Path `/settings/second-factor`. Shown only when signed in, like the Change password page; on an open instance, the page goes back to Settings. The rules are in [accounts.md](../accounts.md#second-factor-236).

- **← Back** returns to Settings, at any step. Leaving during the setup turns nothing on.
- **A short explanation** at the top: "After your password, sign-in will also ask for a 6-digit code from an authenticator app on your phone (Aegis, 2FAS, Google Authenticator, 1Password, Bitwarden…). Someone who learns your password still cannot sign in."

### When it is off

The page opens on the first of three steps, all on the same page.

1. **Password**: **Current password** (`autocomplete="current-password"`) and **Continue** (`POST /api/account/second-factor/setup`). Its errors are those of [Change password](#change-password-page).
2. **Scan and confirm**:

   ```
   +--------------------------------------+
   |  1. Scan this QR code with your      |
   |     authenticator app.               |
   |                                      |
   |          ██▀▀▀▀██  ▄▄ ██▀▀▀▀██       |
   |          ██ ██ ██ ▀▄▀ ██ ██ ██       |
   |          ██▄▄▄▄██ █ ▄ ██▄▄▄▄██       |
   |          ▄▄ ▀▄ ▄▄▀█▀▄ ▄  ▀▄▄▀        |
   |                                      |
   |  Can't scan it? Enter this key:      |
   |  JBSW Y3DP EHPK 3PXP ...   [ Copy ]  |
   |                                      |
   |  2. Enter the code the app shows.    |
   |  Code  [ 123456       ]              |
   |                                      |
   |           [ Turn on ]                |
   +--------------------------------------+
   ```

   - **The QR code** is the `qr_png` image, about 200 pixels wide, on white with its margin, whatever the theme, so phones read it in dark mode.
   - **On a phone**, the QR code cannot be scanned by the same phone, so the link "Open in your authenticator app" (the `otpauth://` link) is shown under it as well. Not every app opens it: the key is the fallback.
   - **The key** is in a monospace font, in groups of 4, with **Copy** (which copies it without spaces).
   - **Code**: `autocomplete="one-time-code"`, `inputmode="numeric"`, 6 digits.
   - **Turn on** sends `POST /api/account/second-factor/confirm`.

     | Answer | What happens |
     |---|---|
     | `200` | Step 3. |
     | `400`, `code: "wrong_code"` | "Wrong code. Check that the app shows OpenMaintenance, and that your phone's clock is right." The field is cleared. |
     | `404` | "The setup expired. Start again." and back to step 1. |
     | `429` | "Too many attempts. Try again in N minutes." |

3. **Recovery codes**:

   ```
   +--------------------------------------+
   |  The second factor is on.            |
   |  Your other devices are signed out.  |
   |                                      |
   |  Save these recovery codes. Each one |
   |  signs you in once if you lose your  |
   |  phone. They are shown only now.     |
   |                                      |
   |    k7qm2-x9cfd      3hr8w-pq4za      |
   |    ...                               |
   |                                      |
   |  [ Copy ]  [ Download ]              |
   |                                      |
   |  [ I have saved them ]               |
   +--------------------------------------+
   ```

   - The 10 codes in two columns, in a monospace font.
   - **Copy** copies them one per line. **Download** saves `openmaintenance-recovery-codes.txt`: a line naming the instance and the account, then the codes, one per line.
   - **I have saved them** returns to Settings. Leaving any other way also keeps the second factor on: the codes are lost, and **New recovery codes** makes others.

### When it is on

- "N recovery codes left.", with "Make new ones before you run out." from 3 down.
- **New recovery codes**: asks for the current password (`POST /api/account/second-factor/recovery-codes`), then shows the codes as in step 3 of the setup, with "Your old recovery codes no longer work."
- **Turn off**, in the danger style: asks for the current password and a code ("Code from your app, or a recovery code", `autocomplete="one-time-code"`), and **Turn off** (`POST /api/account/second-factor/disable`). On success, back to Settings with "Second factor turned off." Wrong password and wrong code give the messages above; `429` as above.

## AI agents page

Path `/settings/agents`. Shown only when signed in, like the Change password page; on an open instance, the page goes back to Settings. The rules are in [mcp.md](../mcp.md). On screen, an access token is a "token".

- **← Back** returns to Settings.
- **A short explanation** at the top: "An AI agent such as Claude or Mistral can read and change your data, within what you choose here. It uses a token, never your password."
- **Turned off**: when the operator set `mcp.enabled: false` (`mcp_enabled` of `GET /api/session`), a warning says "The person who runs this OpenMaintenance turned the connection of AI agents off." **Connect an agent** is not shown. The tokens stay listed and can be revoked.
- **Not reachable from outside**: when the page is open without HTTPS, or at a private address, a warning says "Claude's and Mistral's online apps cannot reach this address: they need a public HTTPS address. An agent that runs on your computer may still reach it." A private address is `localhost`, a name with no dot or ending in `.localhost`, `.local`, `.lan`, `.internal` or `.home.arpa`, or an IP address of a private range ([accounts.md](../accounts.md#plain-http)).
- **Connect an agent**, the main button, opens the [dialog](#connect-an-agent).

```
+--------------------------------------+
|  ← Back                              |
|  AI agents                           |
|  An AI agent such as Claude or …     |
|  [ Connect an agent ]                |
|                                      |
|  Claude                  [ Revoke ]  |
|  Read and change                     |
|  Our boat, House                     |
|  Ends 24 Mar 2027 · Last used 2 Jan  |
|  ----------------------------------  |
|  Mistral  Ended          [ Revoke ]  |
|  Read                                |
|  Our boat                            |
|  Ended 1 Dec · Never used            |
+--------------------------------------+
```

### The tokens

`GET /api/account/tokens`, oldest first. With none: "No token yet." Each row shows:

- **Name**, with **Ended** beside it once its end date has passed;
- **Access**: "Read", "Read and change", or "Read, change and delete";
- **Spaces**, by name; "No space left" for a token that reaches none;
- **End**: "Ends 24 Mar 2027", "Ended 1 Dec" or "No end date", in the [date format](./design.md#dates-and-numbers);
- **Last use**: "Last used 2 Jan", or "Never used";
- **Revoke**, which asks first: "Revoke Claude?", "The agent that uses this token loses its access at once. This cannot be undone.", with **Revoke** in the danger style and **Keep it** focused. It sends `DELETE /api/account/tokens/{id}`, and the token leaves the list; the focus goes to the page's heading. A token already gone (`404`) counts as revoked.

A list that cannot be loaded says "Could not load your tokens." with **Try again**.

### Connect an agent

A [form](./design.md#common-parts) with:

- **Name**, 100 characters at most;
- **Access**: **Read**, **Read and change** (preselected), **Read, change and delete**;
- **Spaces**: a checkbox for each of the account's spaces, none ticked;
- **Ends after**: 30 days, **90 days** (preselected), 1 year, Never;
- **Current password** (`autocomplete="current-password"`).

**Create token** waits for a name, one space at least and the password, then sends `POST /api/account/tokens`. An account in no space reads "An agent needs a space: you are not in any yet." and cannot create one.

A refusal keeps the dialog open with what was typed and shows the server's reason. A wrong current password also clears that field. `429` reads "Too many attempts. Try again in N minutes."

### After a token is created

The page shows, above the list, until the page is left or another token is created. It takes the focus.

- "The token is shown only once. Copy it now: leaving this page, or connecting another agent, loses it.";
- **Server address** (the address the page is open at, then `/mcp`) and **Token**, each with a **Copy** button. Where the browser gives no clipboard (plain HTTP), "Could not copy. Select it and copy it.";
- **the steps for Claude** and **for Mistral**, below.

Revoking that token removes this part.

The steps, checked on 2026-12-27 against [Claude's documentation](https://claude.com/docs/connectors/custom/remote-mcp) and [Mistral's](https://docs.mistral.ai/vibe/work/web/connectors/mcp-connectors). Check them again when a provider changes its screens.

**Claude**

1. In Claude, open [Connectors](https://claude.ai/customize/connectors), select **Add**, then **Add custom connector**.
2. Paste the server address, then select **Continue**.
3. For the sign-in, choose **API key**, paste the token and send it as **Authorization: Bearer**. With no **API key** choice, choose **No sign-in** and add, under **Request headers**, `authorization` with the value `Bearer`, a space, then the token.
4. Select **Add**, then **Connect** if it shows.

Under the steps: "Claude needs the address to be public, on port 443." and "On a Team or Enterprise plan, an Owner adds the connector in [Organization settings > Connectors](https://claude.ai/admin-settings/connectors), for the whole organization, and everyone there then acts with your token."

**Mistral**

1. In Mistral, open **Connectors**, select **+ Add Connector**, then the **Custom MCP Connector** tab.
2. Enter a name without spaces, such as `OpenMaintenance`, and paste the server address as the **Server URL**.
3. Select **Connect**. When Mistral asks how to sign in, choose **HTTP Bearer Token** and paste the token.

Under the steps: "Only an administrator can add a connector. On the Free, Pro and Max plans, that is the account's owner."

## Future settings (out of scope for v1)

- "Due soon" window (currently fixed: the last 20% of the interval, 30 days or 10 h at most).
- Hour-meter **staleness threshold** (default: 7 days). Equipments whose `hours_updated_at` is older than this threshold are the ones Home reminds about.
- CSV export.
- Notification settings.

## Layout sketch

```
+------------------------------------------------------+
|  Settings                                            |
+------------------------------------------------------+
|                                                      |
|  Spaces                                              |
|    Our boat                 owner                 >  |
|    House                    member                >  |
|    [ + New space ]                                   |
|                                                      |
|  Account                                             |
|    Signed in as alice · admin                        |
|    Second factor   On · 8 recovery codes left        |
|    [ Change password ] [ Recovery codes ]            |
|    [ AI agents ] [ Sign out ]                        |
|                                                      |
|  Appearance                                          |
|    Theme   ( ) Auto   ( ) Light   ( ) Dark           |
|    [ Show the tour ]                                 |
|                                                      |
|  Localisation (not built yet)                        |
|    Language        [ English        v ]              |
|    Date format     [ DD/MM/YYYY     v ]              |
|    Time format     ( ) 24-hour   ( ) 12-hour         |
|    First day       ( ) Monday    ( ) Sunday          |
|    Number format   [ 1,234.5        v ]              |
|                                                      |
|  Instance                       (admins only)        |
|    Accounts                                          |
|      alice · admin (you)        Last seen today      |
|      bob · second factor    Last seen 3 days ago  ⋯  |
|      carol  Password not chosen yet   Never       ⋯  |
|                                                      |
|    Invites                      [ Create invite ]    |
|      by alice   expires in 6 days     [ Cancel ]     |
|                                                      |
|    Backup                                            |
|      Status     Enabled                              |
|      Directory  /data/backups                        |
|      Retention  7 backups                            |
|      maintenance.20260622-140000.tar.gz 4.2 MB Today |
|                                                      |
|  About                                               |
|    OpenMaintenance v0.1.0                            |
|    ⬆ v0.2.0 available — Release notes ↗             |
|    [ Check for updates ]  Checked just now.          |
|    github.com/vtellier/OpenMaintenance               |
|    MIT License                                       |
|                                                      |
+------------------------------------------------------+
```
