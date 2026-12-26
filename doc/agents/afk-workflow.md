# AFK workflow: one issue, a lane of agents

For an orchestrating session that implements one `ready-for-agent` issue while the maintainer is away. You, the orchestrator, dispatch agents and keep track. The agents read and write the code. The run ends on an open, green pull request; the maintainer merges it.

The maintainer starts the run with: "Run `doc/agents/afk-workflow.md` on issue #N."

**The base** is `main`, unless the run names another branch: [afk-night.md](./afk-night.md) runs this lane once per issue on a release branch. Branch from the base, review against it and open the PR into it.

## Roles

Pass `model` and `effort` on every Agent call, as this table says. The `tdd-implementer` definition defaults to Opus, so leaving them out costs more.

| Role | Agent type | Model, effort | Reads |
|---|---|---|---|
| Orchestrator | this session | Sonnet 5.5, medium (set by the maintainer) | this doc, the issue, the agents' reports, `git log --oneline`, `gh` output |
| Implementer, one per slice | `tdd-implementer` | `sonnet`, `high` | the spec files the issue links, and the code its slice touches |
| Reviewers | the two sub-agents of the `code-review` skill (Standards, Spec) | `opus`, `high` | the diff since the base, and the spec |
| Fixer | `general-purpose` | `sonnet`, `medium` | the findings, and the files they name |

## Steps

1. **Load the run.**
   - Read the issue with `gh issue view N --comments`: its spec links, its `## Slices` section and its `Done when`.
   - Check out the branch the issue names. If it names none, create `type/issue-N-slug` from the base.
   - If the issue has no `## Slices` section, first write 3 to 5 slices into its body. Each slice is a vertical tracer bullet that leaves the app working.
   - Done when the branch is checked out and clean, and you hold the slice list.
2. **Run the slices, in order, one agent at a time.** This is one lane: no worktrees, and no fight over ports 3001, 5173 and 3201.
   - Dispatch the implementer with the [slice prompt](#slice-prompt), in the background, and wait for its notification.
   - Done with a slice when the agent has reported and `git log --oneline <base>..` shows its commits. Then push the branch.
   - Open no pull request yet: CI runs only on pull requests, and the review bot (`claude-code-review.yml`) spends the maintainer's usage on every push to one.
   - If a slice fails (the agent reports itself blocked, or made no commit), dispatch one fresh implementer with the failed report attached. A second failure is a [stop](#stop).
3. **Review.**
   - Run the `code-review` skill against the base, with its two sub-agents on `opus`, `high`.
   - Classify every finding:
     - **fix**: a bug, a spec mismatch, a missing test, a standards breach;
     - **ask**: it needs a product decision, or it contradicts the spec.
   - Done when every finding is classified.
4. **Fix.**
   - Dispatch one fixer with every **fix** finding. A fix that changes behaviour goes test-first.
   - Done when its commits are in, and each **fix** finding is reported fixed or explained.
5. **Open the pull request.**
   - Push, then open the PR with `Closes #N`, its body written with the `pr` skill. Under **Decisions for the maintainer**, list every **ask** finding and every choice an agent made because the spec was silent.
   - Post the review findings as one PR comment.
   - Done when the PR exists.
6. **Turn it green.**
   - Watch the checks with `gh pr checks --watch`.
   - On a red check, dispatch one fixer (`sonnet`, `medium`) per cause, push, and watch again: two rounds at most.
   - If the review bot ran (it reviews only PRs into `main`), read its first comments once:
     - real bugs get one fixer round;
     - everything else goes into the PR body.

     Its reviews of later pushes are left for the maintainer.
   - Done when the checks are green and the bot's comments are fixed or listed.
7. **Close the run.**
   - On the branch, as `CLAUDE.md` asks:
     - update `README.md` if a feature changed;
     - tick the issue's line in `ROADMAP.md`;
     - add a `STATUS.md` entry.
   - Push, then send a push notification (`PushNotification` tool): the PR link, the state of the checks, and how many decisions wait for the maintainer.
   - You never merge.

## Slice prompt

```
Implement slice <k> of <n> of issue #<N> on branch <branch>, test-first: load the tdd skill.
Slice: <the slice's text from the issue>.
Spec: <the files the issue links>. Read what this slice needs.
Already in place: <one line per earlier slice>.
Commit each green step, with #<N> in the message (the maintainer approved commits on this branch by starting the run). Leave pushing to the orchestrator.
Tests: in each cycle only your own, by name or by file, red then green; once at the end, `go test -tags noasm ./...` for backend work (the noasm tag is on every go command of the project, #363), and one `pnpm test` for frontend work. CI runs the full suites.
Where the spec is silent, take the most conservative choice, and list it.
Report in 15 lines at most: commits, tests run and their result, choices made where the spec was silent, anything left undone.
```

## Rules

- **Tokens.** You read reports, `git log --oneline` and `gh` output; agents read the diffs and the source. Hand agents paths, not pasted content. Run one lane at a time, and use Opus only for the review.
- **State lives outside your context.**
  - Before the PR exists, the state is the issue's slice list plus `git log --oneline <base>..`. Once it exists, keep a progress checklist in the PR body.
  - Auto-compaction is allowed during the run; the maintainer approved it in advance.
  - After a compaction, read this doc, the issue and the PR body again.
- **Gates from `CLAUDE.md`.** Starting the run with this doc is the confirmation `CLAUDE.md` asks for before committing, for the issue branch only. Push only the issue branch, never `main`. Leave merging to the maintainer.
- **Waiting.** Wait for agent notifications and `gh pr checks --watch`. Waiting with `until ! pgrep -f '<pattern>'` never ends: the loop matches its own command line.

## Stop

Send a push notification with the reason, then end the run, when:

- a slice fails twice;
- the checks are still red after two fix rounds;
- the spec contradicts itself, or contradicts the code, in a way no conservative choice settles;
- a denied permission blocks the next step. Report the denial; leave it to the maintainer.
