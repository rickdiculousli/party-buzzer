# Working in party-buzzer

Trusted-LAN party game server with three Preact surfaces: player `/`, host `/host`, board `/board`. Authentication, hostile-client defenses, remote services, and a general plugin framework are out of scope.

## Reading map (read only for the area you touch)

- [ARCHTECTURE.md](ARCHTECTURE.md): component map, wiring, cross-cutting invariants.
- [docs/design.md](docs/design.md): §1 before layout/light/motion decisions; §4 for the `fx-*` interest kit (reuse `fx-*` classes before writing any new `@keyframes`); §9 for canon vocabulary.
- [docs/backlogs/README.md](docs/backlogs/README.md): leave `poc (deferred)` modes alone unless explicitly un-deferred.
- [docs/adr/README.md](docs/adr/README.md): non-obvious trade-offs and external constraints.
- [tools/README.md](tools/README.md), [README.md](README.md), and [docs/question-styles/README.md](docs/question-styles/README.md): CLI tools, saving/undo, pack writing.

## Extension games

Each folder in `extensions/` is a separate git-ignored repo ([extensions/README.md](extensions/README.md)):

- Run `git pull --ff-only` inside the extension repo before editing it, and commit inside it before finishing (removing a party-buzzer worktree deletes uncommitted extension edits without warning).
- Land engine changes in `party-buzzer` before extension changes that depend on them.
- Never name a private extension repo's games in commits, branches, code, or docs here.

## Workflow gates

- Write no new code comments (decisions go in `docs/adr/`); `npm run comments -- strip <files>` removes them.
- Reuse design tokens (`client/tokens.css`), existing components, and `fx-*` interest-kit classes (`client/fx.tsx`) before writing new `@keyframes`.
- Tune motion in `npm run motion`; declare audio cues in `client/audio/kits/` and run `npm run audio:ingest`; finish UI work with `npm run qa:perf` (skip while iterating).
- Before landing a change to a question's reveal, the scores or any of their sounds, run `npm run build && npm run qa:listen` and get 0 failed (skip while iterating).
- Before calling motion, visuals, sound, phone/host controls, round/timer lifecycles, or minigame gameplay done, run the `adversarial-qa` skill (evidence from `tools/qa/` and `tools/audio/`, fresh critics, blind eye read for visuals).
- For frozen board/phone inspection or annotation batches, use the `review-workbench` skill.

## Validation

Fresh worktrees need `npm ci` first.

```sh
npm run test:changed                               # XS/S/M verify (affected tests + comments + boundaries)
npm run typecheck                                  # seeded strict + erasableSyntaxOnly
npm run boundaries                                 # architectural, asset, copy, private-extension, doc checks
npm test                                           # L verify-full (all unit tests)
npm run build                                      # required before testing on npm start
npm run audio:ingest                               # solve cue gains and regenerate client/audio/catalog.generated.json (-- --check verifies)
npm run audio:story -- story                       # whole-round ending checks from shared/choreography.ts
npm run qa:perf                                    # end of UI work
npm run qa:listen                                  # end of reveal or sound work: endings played on a real board
npm run test:review -- --grep @stage               # bounded review (@core for shared board/phone CSS)
```

- `npm start` serves `dist/`; Vite's HMR proxy expects HTTP on `:8080` and omits `/spoken` ([ARCHTECTURE.md](ARCHTECTURE.md#development-and-validation)).
- `sim*`, `probe`, and `walk-*` mutate the live room; use a disposable room. Check physical devices/mics against [docs/manual-checklist.md](docs/manual-checklist.md).

<!-- bmesh:done -->
## Definition of done
A change is done when all of these hold: the repo's verify commands pass (`npm run test:changed`); a change sized M or larger (its spec's `size` as built: a change whose scope grew is sized by what it grew to, and work with no spec is sized as a spec would be (by risk, not file count: XS trivial local tweak, S contained change or small targeted edits across files, M new behavior or nontrivial refactor across modules, L architectural shift, storage/wire migration, or breaking external/cross-repo contract); at medium effort for M, high for L or larger) was reviewed once against its spec by Gemini 4 Neon in a session that didn't write it and the findings were fixed, while an XS or S change is done on verify alone; the branch is rebased onto `main` with verify re-run; it is merged fast-forward to `main` and pushed to `rickdiculousli/party-buzzer`. If the rebase conflicts, resolve it: read your spec and the specs that landed since you branched, make every intent hold, widen your spec if a landed one changes what yours must look like, re-validate, then merge. Stop only when the widened scope can't be met from the specs alone; then report the block with `bmesh node event blocked` and the reason. End with one line: what's done (the commit on `main`), its push state from a fresh fetch (pushed, with the commit `origin/main` is at and that it contains yours, or not pushed and why), what wasn't checked, and what, if anything, waits on the operator. Say what each thing is: the first time a message names a spec, issue, PR, commit, job or numbered item, it says in plain words what that is, with the number after it in brackets if at all, so the operator never has to look anything up. The last line is final: it reads on its own, names nothing not explained above it, and says in plain words what waits on the operator and what they'd do about it.
<!-- /bmesh:done -->

<!-- bmesh:proposals -->
## Proposals
Specs live in `docs/proposals/NNN-slug.md` (the template is `bmesh spec template`; the lifecycle is in `docs/proposals/README.md`). The build thread owns its spec's status: it sets `done` on its own branch, so the spec lands with its code; a build in flight, or blocked, is its lead's node on the mesh, never a status in git. Rejected specs stay so they aren't re-proposed. A spec the operator picks is built by a buildermesh lead (see Buildermesh below).
<!-- /bmesh:proposals -->

<!-- bmesh:mesh -->
## Buildermesh
Builds here run as nodes on a buildermesh mesh through the `bmesh` CLI: a lead owns one spec in its own worktree, executors build pieces on branches under the lead's and hand them back through the mesh, and routines run this repo's checks. The repo's routine kinds live in `.bmesh/routines/<kind>.toml` (`verify` runs `npm run test:changed`; `review` asks Gemini 4 Neon, in a session that never saw the change, for findings; add a kind rather than a script when a check should be recorded). Commit before queueing a job: a job names a commit, and every result is recorded under that commit's tree hash, so a deterministic kind answers a repeat run from its record. A spec lands with its code, reading `done` in the tree that lands, and `bmesh land` rewords the landed commit to carry its proof as two trailers, `Spec: NNN` and `Verified: <entries>` (`verify ok t:<tree8>; review ok t:<tree8> m:<model>`), composed from the results a box or the operator recorded for the landed tree; a lead's `bmesh node event done` is the last word: it refuses until that commit is on `origin/main` with such a result for every entry. Every read of the approval key first shows a `bmesh:` dialog naming what it signs; a Keychain prompt about bmesh with no such dialog before it is not bmesh's, and the operator denies it.
<!-- /bmesh:mesh -->

<!-- bmesh:rules customized -->
## Engineering rules
Repo rules above win on conflict.

- Smallest complete change: reuse existing helpers/components, delete dead code first, skip unasked features/wrappers/dependencies, and finish every caller and test you break.
- Fix the first place it went wrong (guard only legitimate states); if two fixes fail on the same assumption, stop and test the assumption.
- Prove it on the real thing, not a proxy; before trusting a measurement, name its limiter and rule out confounders.
- Turn any rule stated twice into a check or test; leave a focused test for new non-trivial logic, and file an issue for any shortcut with a known limit.
- Do reversible work and report it; ask only what reading or experimenting can't settle.
- Use `pick-principles` before M/L design or architecture shifts.
<!-- /bmesh:rules -->
