# AFK night: the v2.0.0 release branch

For an orchestrating session that runs overnight and leaves a release ready for the maintainer: every phase 1 issue of #224 implemented, reviewed and green, gathered on `release/v2.0.0`, with one pull request into `main`. The maintainer reviews it, merges it and tags v2.0.0 in the morning.

The maintainer starts the run with: "Run `doc/agents/afk-night.md`. I'm AFK."

Each issue goes through the lane of [afk-workflow.md](./afk-workflow.md), with `release/v2.0.0` as its base. Read that doc first: its roles, models, slice prompt, rules and stop conditions all apply. This doc only says what differs.

## The queue

In this order. An issue waits only for the issues it names.

| # | Issue | Waits for |
|---|---|---|
| 1 | #227 Bind address, trusted proxies and host names | |
| 2 | #228 Refuse to start | #227 |
| 3 | #229 HTTP hardening, and the leftovers of #240 | |
| 4 | #230 Security headers and shipped fonts | |
| 5 | #226 Invites and the Instance section | |
| 6 | #232 Dependency checks in CI | |
| 7 | #231 Security docs and `SECURITY.md` | every issue before it that landed |

The specs are on `release/v2.0.0`: `doc/server.md`, `doc/accounts.md`, `doc/configuration.md`, `doc/gui/settings.md`, `doc/gui/sign-in.md`, `CONTRIBUTING.md` and ADR 0007. Each issue links its own.

## Steps

1. **Load the night.**
   - Check out `release/v2.0.0`, pull it, and check the tree is clean.
   - Read #224: its **Work** checklist is the night's state. Ticked issues have landed; skip them.
   - Skip an issue without the `ready-for-agent` label: its spec is not approved. Say so in the final notification.
   - Done when you hold the queue and know which issues are left.
2. **Run each issue that is left, in queue order.**
   - Run afk-workflow.md steps 1 to 6, with base `release/v2.0.0`.
     - Step 5: the PR says `Part of #N`, not `Closes #N`. GitHub closes issues only when a PR merges into `main`; the release PR closes them all.
     - An **ask** finding gets the most conservative choice that fits the spec, made by the fixer and listed under **Decisions for the maintainer**. A finding no conservative choice settles stops that issue.
   - Then, instead of step 7:
     - update `README.md` if a feature changed;
     - squash-merge the PR into `release/v2.0.0` once its checks are green, so each issue is one commit: `gh pr merge <PR> --squash --delete-branch`;
     - switch back to `release/v2.0.0` and pull;
     - tick the issue in #224's **Work** checklist, with the PR number.
   - **An issue that stops** keeps its PR open and unmerged. Add one line under its entry in #224 with the reason, and go on with the next issue that does not wait for it.
   - Done with an issue when it is ticked in #224, or stopped with its reason written there.
3. **Open the release pull request**, from `release/v2.0.0` into `main`.
   - Tick the issues that landed in `ROADMAP.md`, and add one `STATUS.md` entry for the night. Push.
   - Title: `release: v2.0.0`. Body written with the `pr` skill:
     - `Closes` with every issue that landed;
     - one line per issue, with its PR;
     - **Decisions for the maintainer**: every issue PR's decisions, grouped by issue, with a link to each;
     - **Upgrade notes**, ready for the release: first, that an existing install stops until it creates an account, listens on loopback or opts in (`doc/server.md`); then that an install reached by name needs `server.hostnames`; then a command-line example of `account add`;
     - **Before you merge**: test the upgrade on a copy of a real database; turn on private vulnerability reporting in the repository settings (#231); the issues that stopped or were skipped, if any. Merge with **Create a merge commit**, not squash, so `main` keeps one commit per issue.
   - Done when the PR exists.
4. **Turn it green**, as afk-workflow.md step 6. The review bot reviews this PR: read its first comments once. Fix real bugs with one fixer round, and list everything else in the body.
5. **Close the night.** Send a push notification: the release PR link, the state of its checks, how many issues landed and how many stopped, and how many decisions wait.

## Rules

- **The one merge you make** is an issue PR into `release/v2.0.0`, once green. You push issue branches and `release/v2.0.0`. You never merge into `main`, never push to `main` and never tag. Leave the release PR, the tag and the release to the maintainer.
- **A vulnerability waiver** (#232, `CONTRIBUTING.md`) is allowed only for an advisory with no fixed version. List each one under **Decisions for the maintainer**.
- **The state lives in #224 and in git.** After a compaction, read this doc, afk-workflow.md, #224, and `git log --oneline main..release/v2.0.0`. The current issue's PR body holds its own progress.
- **One lane all night.** One agent at a time, and no worktrees.
- **Stop the whole night** (a push notification with the reason) only when `release/v2.0.0` itself is broken: an issue PR's checks fail on something its own diff did not touch, and one fixer round on `release/v2.0.0` does not fix it. Otherwise, a stopped issue stops only itself.
