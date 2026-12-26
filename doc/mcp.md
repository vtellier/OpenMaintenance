# MCP server: AI agents

An AI agent such as Claude or Mistral reaches an instance through the [Model Context Protocol](https://modelcontextprotocol.io) (MCP), at `/mcp`, in the same binary as the app. It acts for one account, with an [access token](../CONTEXT.md#access). The decisions are [ADR 0017](./adr/0017-agents-use-access-tokens.md) and the spec is #369.

In this version an agent can only list the spaces it reaches. The tools that read, change and delete come in later tickets (#372 to #375).

## Connecting an agent

1. In Settings, open [AI agents](./gui/settings.md#ai-agents-page), select **Connect an agent**, and copy the address and the token. The token is shown once.
2. Give them to the agent. The page shows the steps for Claude and for Mistral ([gui/settings.md](./gui/settings.md#after-a-token-is-created)). Any other agent takes the address `https://your-instance/mcp` and the header `Authorization: Bearer <token>`.

Claude's and Mistral's online apps connect from their providers' servers, so they need a public HTTPS address. [Claude's documentation](https://claude.com/docs/connectors/custom/remote-mcp) asks for port 443. An agent that runs on your computer can reach a private one.

With curl, on the machine that runs the instance (`$COOKIE` is a signed-in session):

```bash
curl -s -b "$COOKIE" -H 'Content-Type: application/json' http://localhost:3001/api/account/tokens \
  -d '{"name":"curl","spaces":["my-space"],"current_password":"…"}'

curl -s http://localhost:3001/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_spaces","arguments":{}}}'
```

## The endpoint

- **One address, `/mcp`**, with the Streamable HTTP transport of the official Go library (`modelcontextprotocol/go-sdk`). It is **stateless**: each request stands alone, and no session is kept. Answers are JSON.
- **Only `POST` does anything** (`405` otherwise, once the token is accepted). Anything under `/mcp/` answers `404`: neither falls back to the web UI.
- **One call per request.** A JSON-RPC batch (an array) is refused with `400`, so that the [request limit](#limits) counts calls. `subscriptions/listen` is refused too: the server has nothing to notify.
- **Every protection of the app applies** ([server.md](./server.md)): host names, trusted proxies, the 1 MB body limit, timeouts, security headers, and the refusal of requests from other sites ([accounts.md](./accounts.md#requests-from-other-sites)).
- **There is no OAuth.** Every address under `/.well-known/` that names no file answers `404`, so a client that looks for OAuth metadata finds none.

The answers before the protocol, in the order they are checked:

| When | Answer |
|---|---|
| `mcp.enabled: false` ([configuration.md](./configuration.md)) | `404` |
| [Open instance](./accounts.md#open-instance-or-sign-in) | `403`: agents need an account |
| Plain HTTP from a public address | `403`, by the [rule for passwords](./accounts.md#plain-http); `auth.allow_insecure_sign_in` lifts it too |
| No token, or one that is unknown, ended or revoked | `401`, `WWW-Authenticate: Bearer`, the same for all four |
| Too many requests | `429`, `Retry-After` |

## Access tokens

| Field | Description |
|---|---|
| Name | 1 to 100 characters, trimmed, with no control character. Two tokens can share a name. |
| Level | `read`; `change` (read and change), the default; `delete` (read, change and delete) |
| Spaces | At least one, among the account's spaces when the token is created |
| End | `30d`, `90d` (default), `1y`, or `none` |
| Last use | The day (UTC) the token was last accepted, or never |

- **The token** is `omt_` followed by 32 random bytes in base64url. Only its SHA-256 hash is stored, as for [sessions](./accounts.md#sessions). It is shown once.
- **It travels in `Authorization: Bearer`**, never in the address. A token put in an address by mistake is replaced by `omt_[redacted]` in the request log.
- **It works only on `/mcp`.** The API refuses it, and `/mcp` ignores the session cookie.
- **A token cannot be edited.** To change its access, revoke it and create another.
- **An account has 20 at most**, ended ones included. An ended token stays listed until it is revoked.
- **Creating one asks for the current password**, counted by the [guessing protection](./accounts.md#guessing-protection) like Change password.
- **Using one does not change the account's "last seen".**

### What a token reaches

The token's spaces that the account is **still** a member of, checked on every request. A row elsewhere answers as a row that does not exist ([spaces.md](./spaces.md#access)).

- Spaces the account joins later stay out of its tokens.
- Ending a membership, or deleting a space, takes the space out of the tokens for good: joining again does not give it back.
- A token left with no space still connects, and reads an empty list.

A token gives no access to accounts, invites, members, space settings, backups, updates, passwords, the second factor or tokens, whatever the account is.

### How a token ends

- Its end date passes.
- Its account revokes it.
- The account's password is changed or reset (Change password, `account reset-password`, an admin's **Reset password**), or a [set-password link](./accounts.md#set-password-links) is used: **all** its tokens end.
- The account is removed.

Turning the second factor on or off, and `account remove-second-factor`, leave tokens as they are.

A revocation, like a removed membership, takes effect on the next request.

## Limits

- **120 requests a minute per token**, then `429` with `Retry-After`, to stop an agent in a loop. A refused request does not count. The count is kept in memory: a restart clears it.
- **A refused token does not make an address wait**: the agents of many people share the addresses of Claude and Mistral, and 32 random bytes cannot be guessed. Each refusal is logged on one line, without the token: `mcp: token refused: ip=203.0.113.7`.

## Tools

The tool list shows only what the token's level allows, and every call checks the level again.

| Tool | Level | What it does |
|---|---|---|
| `list_spaces` | read | The spaces the token reaches: `slug` and `name`, by name |

A tool goes through the API's own handlers, inside the server, as the token's account limited to the token's spaces. So validation, reach, side effects and computed fields are the API's, and are written once. A refusal is a tool error with the API's reason; an internal error stays generic.

## API

Signed in only; the contract is in `backend/api/openapi.yaml`. On an open instance they answer `401`, like Change password.

| Route | What it does |
|---|---|
| `GET /api/account/tokens` | The account's tokens, oldest first: `id`, `name`, `level`, `spaces` (slug and name), `created_at`, `expires_at` (or null), `ended`, `last_used_on` (or null). Never the token. |
| `POST /api/account/tokens` | `{name, level, spaces, lifetime, current_password}`: `level` and `lifetime` are optional. `201` with the same fields and `token`. Errors: `400` for the name, the level, the lifetime, no space, a space that is not the account's ("Space not found") or a wrong current password (`"code": "wrong_current_password"`); `409` at 20 tokens; `429` while waiting; `403` for plain HTTP from a public address. |
| `DELETE /api/account/tokens/{id}` | Revokes it: `204`. Another account's token answers `404`. |

`mcp.enabled: false` turns `/mcp` off; these routes stay, so tokens can still be seen and revoked. `GET /api/session` says which it is (`mcp_enabled` of the account), for Settings.

## Data

Schema version 21 adds two tables:

| Table | Columns |
|---|---|
| `access_tokens` | `id` (never reused), `account_id`, `name`, `token_hash` (unique), `level`, `created_at`, `expires_at` (or null), `last_used_on` (or null) |
| `access_token_spaces` | `token_id`, `space_id` |
