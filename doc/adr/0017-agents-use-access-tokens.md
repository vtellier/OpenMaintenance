# 17. AI agents use access tokens, through the official MCP library

Date: 2026-12-27 · Spec: #369 · Issue #370

## Context

People want their AI agents (Claude, Mistral) to read and change their maintenance data, without giving them their password or more access than they choose. Those agents speak the Model Context Protocol (MCP). The session cookie of [ADR 0006](./0006-accounts-and-sign-in.md) does not suit them.

## Decision

- **The MCP server is part of the binary**, at `/mcp`: Streamable HTTP, stateless.
- **Access is by token, not OAuth.** The person creates an access token and pastes it in the agent. Claude and Mistral both accept a fixed bearer token.
- **Tokens are apart from sessions.** A token has a level, a list of spaces and an end; it works only on `/mcp`, and a session only on the API.
- **The protocol is handled by the official Go library**, `modelcontextprotocol/go-sdk`, a new direct dependency. No OAuth part of it is used.
- **Tools call the API's handlers in process.** A tool builds a request and gets the API's answer, as the token's account limited to the token's spaces. No rule is written twice.

The rules are in [mcp.md](../mcp.md).

## Consequences

- The app stays out of OAuth: no public registration or token routes.
- A token is a secret the person handles: whoever reads it has its access until it ends or is revoked. The end date, the narrow level and the chosen spaces bound that.
- A tool costs an internal HTTP round trip with no network, and is limited to what the API can express. A rule the API lacks, such as "create these tasks all or none", is added to the API.
- Each tool declares its level and the API routes it may call. A route it does not declare is refused.
- The library brings its own dependencies; `make vulncheck` covers them.

## Alternatives considered

- **OAuth.** Rejected: the app would become an authorization server, a large attack surface for a self-hosted app with a few accounts.
- **Tokens that also work on the API.** Rejected: one leaked token would then reach members, invites and passwords, whatever level it was given.
- **Writing the protocol ourselves.** Rejected: it had a major revision in July 2026, and the library follows it.
- **A shared layer below the handlers**, called by both. Rejected for now: the rules (validation, reach, side effects, answers) live in the handlers, and moving them all is a large rewrite for no gain to the user.
- **A separate process or stdio server.** Rejected: the online apps need a public address, which the instance already has.
