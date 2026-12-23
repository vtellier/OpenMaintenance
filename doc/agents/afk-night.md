# AFK night: a release branch

For an orchestrating session that runs overnight and leaves a release ready for the maintainer: every issue of the release implemented, reviewed and green, gathered on `release/vX.Y.Z`, with one pull request into `main`. The maintainer reviews it, merges it and tags it in the morning.

The maintainer starts the run with: "Run `doc/agents/afk-night.md` for vX.Y.Z, tracking issue #T. I'm AFK."

Each issue goes through the lane of [afk-workflow.md](./afk-workflow.md), with `release/vX.Y.Z` as its base. Read that doc first: its roles, models, slice prompt, rules and stop conditions all apply. This doc only says what differs.

## The queue

The queue is the **Work** checklist of #T, in its order. An issue waits only for the issues it names there. Each issue links its own specs, which are on the release branch.

## Steps

1. **Load the night.**
   - Check out `release/vX.Y.Z`, pull it, and check the tree is clean. If it does not exist, create it from `main` and push it.
   - Read #T: its **Work** checklist is the night's state. Ticked issues have landed; skip them.
   - Skip an issue without the `ready-for-agent` label: its spec is not approved. Say so in the final notification.
   - Done when you hold the queue and know which issues are left.
2. **Run each issue that is left, in queue order.**
   - Run afk-workflow.md steps 1 to 6, with base `release/vX.Y.Z`.
     - Step 5: the PR says `Part of #N`, not `Closes #N`. GitHub closes issues only when a PR merges into `main`; the release PR closes them all.
     - An **ask** finding gets the most conservative choice that fits the spec, made by the fixer and listed under **Decisions for the maintainer**. A finding no conservative choice settles stops that issue.
   - Then, instead of step 7:
     - update `README.md` if a feature changed;
     - squash-merge the PR into `release/vX.Y.Z` once its checks are green, so each issue is one commit: `gh pr merge <PR> --squash --delete-branch`;
     - switch back to `release/vX.Y.Z` and pull;
     - tick the issue in #T's **Work** checklist, with the PR number.
   - **An issue that stops** keeps its PR open and unmerged. Add one line under its entry in #T with the reason, and go on with the next issue that does not wait for it.
   - Done with an issue when it is ticked in #T, or stopped with its reason written there.
3. **Open the release pull request**, from `release/vX.Y.Z` into `main`.
   - Tick the issues that landed in `ROADMAP.md`, and add one `STATUS.md` entry for the night. Push.
   - Title: `release: vX.Y.Z`. Body written with the `pr` skill:
     - `Closes` with every issue that landed;
     - one line per issue, with its PR;
     - **Decisions for the maintainer**: every issue PR's decisions, grouped by issue, with a link to each;
     - **Upgrade notes**, ready for the release: what an existing install must do or will notice, the schema change first;
     - **Before you merge**: test the upgrade on a copy of a real database; the issues that stopped or were skipped, if any. Merge with **Create a merge commit**, not squash, so `main` keeps one commit per issue.
   - Done when the PR exists.
4. **Turn it green**, as afk-workflow.md step 6. The review bot reviews this PR: read its first comments once. Fix real bugs with one fixer round, and list everything else in the body.
5. **Close the night.** Send a push notification: the release PR link, the state of its checks, how many issues landed and how many stopped, and how many decisions wait.

## Rules

- **The one merge you make** is an issue PR into `release/vX.Y.Z`, once green. You push issue branches and `release/vX.Y.Z`. You never merge into `main`, never push to `main` and never tag. Leave the release PR, the tag and the release to the maintainer.
- **A vulnerability waiver** (`CONTRIBUTING.md`) is allowed only for an advisory with no fixed version. List each one under **Decisions for the maintainer**.
- **The state lives in #T and in git.** After a compaction, read this doc, afk-workflow.md, #T, and `git log --oneline main..release/vX.Y.Z`. The current issue's PR body holds its own progress.
- **One lane all night.** One agent at a time, and no worktrees.
- **Stop the whole night** (a push notification with the reason) only when `release/vX.Y.Z` itself is broken: an issue PR's checks fail on something its own diff did not touch, and one fixer round on `release/vX.Y.Z` does not fix it. Otherwise, a stopped issue stops only itself.
