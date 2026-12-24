# 0002 — Lean specification pilot: review and next step

- **Status:** Proposed
- **Date:** 2026-12-24

## Context

[ADR 0001](0001-move-daily-triage-to-orca.md) (decisions 10 and 11) started a
small Lean pilot on the category folder tree: a Lean model with proofs, a table
of cases generated from the model, and Jest suites that check the TypeScript
implementation against the table, without Mathlib. It ran for 4 weeks or 6
worker runs, whichever came first, and was to end with a review against the
success and stop criteria written in `spec/lean/README.md`. This ADR is that
review and proposes what happens next. The owner decides.

### What the pilot built

Five worker runs, one pull request each (#603 to #607), merged between
2026-12-22 and 2026-12-24. Run 6 is this review.

| Run | Scope                                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------- |
| 1   | The model (subtree, naming rule, fingerprint), first invariants, the generator, the Jest check            |
| 2   | Order independence of the naming rule, subtree and fingerprint; set semantics of `categoryFolderSetHash` |
| 3   | `listCategoryTree`: the `_` prefix, the depth limit, and that its output is well-formed                   |
| 4   | The sweeper's re-evaluation decision and the classifier's rename decision, and that they agree            |
| 5   | Intended re-evaluation scope, a fix to the sweeper, CI hardening, level-by-level fetching proved          |

The Lean project is about 1,640 lines: the model about 210, the generator about
370, and theorems with proofs about 1,060. About 25 theorems carry a statement
meant for the owner; the rest are helpers. The generated table is about 515 KB.
Three Jest suites in the function workspaces check about 2,400 cases against
the real code.

### What it found

- **No disagreement between the model and the modeled functions.** Every case
  in the table matched the TypeScript implementation on the first run of each
  section. The pure functions the pilot targeted were already correct.
- **One real defect, next to the model rather than inside it.** Writing the
  sweeper's decision down (run 4) brought out a lost update. The sweeper
  recorded a folder's fingerprint after publishing. If the classifier had
  already moved the document by then, that write replaced the classifier's
  fingerprint, and the next sweep re-evaluated the document once more for
  nothing. Run 5 fixed it with a transaction that writes only while the
  document is still in the swept folder. The fix is covered by a unit test; it
  is a timing property and is not proved.
- **Two documentation mismatches.**
  - `categoryFolderSetHash` was documented as depending only on the set, but
    repeated IDs count (run 2). This is harmless in practice and the comment
    was corrected in run 5.
  - The re-evaluation trigger is narrower than what the classifier looks at
    once a document is re-evaluated, and nothing said whether that was
    intended (run 4). The owner decided it is. It is now written down as the
    intended scope and pinned by three theorems (run 5).
- **Deliberate bugs are caught.** All 26 bugs put into the modeled code, the
  sweeper and the classifier failed the suites, each failing between 1 and 543
  cases. All 3 ways of letting the table go stale (an edited model, a new Lean
  file, a hand-edited table) failed the digest check. The one mutation that
  survived behaves exactly like the original code.

### Against the criteria

The success criteria from `spec/lean/README.md`:

- **The owner can confirm every theorem means what they want without reading
  a proof.** Mostly met. The owner answered the run 4 scope question from the
  theorem statements and the findings alone, and has not asked for any
  statement to be restated. The owner has not confirmed every statement one by
  one; that is part of the decision below.
- **The table catches deliberate bugs in the modeled functions.** Met (see
  above).
- **A small change to a modeled function costs a worker run no more than one
  extra step in Lean.** Not tested. No routine change to a modeled function
  happened during the pilot. The run 5 fix and the doc-comment corrections
  touched code the model does not cover and needed no Lean change.

The stop criteria:

- **Proofs need repair after routine TypeScript changes.** Did not happen. There
  were no routine changes to modeled code to repair against, so this says
  little either way.
- **The theorems stop matching how the owner describes the behavior.** Did not
  happen. The one gap that appeared (the re-evaluation scope) was closed by
  writing the owner's description into the theorems.

### Effort and maintenance cost so far

- **Effort.** Each run was a single worker run of a few hours. Most of the time
  went into proofs. The core library lacks lemmas that Mathlib would provide,
  so several had to be proved by hand.
- **Regenerating the table needs Lean.** Only the worker host has the toolchain
  installed. The owner's devcontainer does not.
- **The toolchain is pinned.** Lean is pinned in `spec/lean/lean-toolchain`
  (v4.37.1) and elan in the worker host's install script. Renovate does not
  track either.

### CI, as it stands

- **The implementation checks run in CI today.** The table and the digest check
  run in the existing per-function test matrix (the re-classification sweeper
  and the file classifier). A stale or hand-edited table fails CI without Lean.
- **The proofs do not run in CI.** The `spec-lean` job that would build the
  proofs and confirm the committed table matches the model is not in
  `test.yml`. It waits for the owner's own workflow pull request; the current
  job text is in #607. Until then, a Lean change is proved only on the machine
  that runs `npm run spec:lean`. The digests confirm the script ran, not that
  the build behind it was green.
- **The AI review workflow is not in yet.** It is described in `CLAUDE.md` and
  `REVIEW.md` is committed, but no Review workflow exists under
  `.github/workflows/`, so none of the pilot's pull requests received a
  `Review result` status. The owner reviewed and merged each by hand.

## Decision

Proposed: **continue, narrowed.** Keep what was built as a maintained
specification, finish its CI wiring, and model more only when a change
reaches the cross-function agreement the model covers or when a concrete risk
calls for it. Run no further scheduled pilot runs.

The reasons:

- **The value has appeared where functions must agree, not in the pure
  functions.** The modeled functions were already correct. What the pilot paid
  for was making the classifier–sweeper contract explicit. That brought out one
  real defect and one unstated design decision, and it pinned both.
- **The cost of keeping what exists is small** once the `spec-lean` job runs.
  The model changes only when the covered behavior changes, and the digest
  check already stops a stale table from merging.
- **The unconfirmed success criterion needs real changes to test.** The
  maintenance cost of a modeled function only shows when one changes.
  Continuing on demand tests it on real work instead of invented runs.

### Alternatives

1. **Continue and expand on a schedule.** Plan further runs on new targets
   (below). This gives the most coverage, but on current evidence the targets
   left are mostly correct already. Each run costs proof effort without the
   core-library lemmas, and the Lean surface the owner must read keeps growing.
2. **Continue, narrowed (proposed).** Keep the model, proofs and table. Add the
   CI job and toolchain tracking. Model a new area only on demand.
3. **Stop.** Keep the table and the Jest suites as ordinary regression tests and
   delete `spec/lean/` and the digest check, as ADR 0001 foresaw. This costs the
   least, but the table then becomes a fixed fixture: any intended change to a
   covered behavior means editing a 515 KB generated file by hand, or deleting
   the cases it touches. The theorems are lost as the written statement of the
   classifier–sweeper contract.

### What each means for maintenance

| Concern                                  | Expand                              | Narrowed (proposed)                                              | Stop                                      |
| ---------------------------------------- | ----------------------------------- | ---------------------------------------------------------------- | ----------------------------------------- |
| Who regenerates the table                | Worker runs, planned                | Whoever changes covered behavior; a worker run if the owner has no Lean | Nobody; the table is frozen               |
| Proofs checked in CI                     | Needs the `spec-lean` job           | Needs the `spec-lean` job                                        | Not applicable                            |
| Lean toolchain updates                   | Renovate, no automerge, monthly     | Renovate, no automerge, monthly or quarterly                     | None                                      |
| Proof repair after a toolchain update    | Expected now and then; a worker run | Same, less often                                                 | None                                      |
| What the owner reads                     | New theorem statements every run    | Statements only when covered behavior changes                    | Nothing                                   |
| Intended change to covered behavior      | Model first, then code              | Model first, then code                                           | Hand-edit or drop table cases             |

Toolchain tracking does not touch a workflow file. It is a Renovate rule for
`spec/lean/lean-toolchain` and the elan version, with automerge off, because a
Lean release can rename or deprecate the core lemmas the proofs use (the pilot
already met deprecations).

### What would be modeled next

If the pilot continues, in order of expected value:

1. **The classifier–sweeper interplay over time.** This means the sequence of
   writes each side makes across a sweep and a classification, and the property
   that a document is republished at most once per change. The one real defect
   lived here, and it is now covered only by a unit test.
2. **What the classifier stores when it first files a document.** The sweep
   theorems assume the stored fingerprint, rule hash and folder-set hash are
   what the classifier computes at filing. Modeling that write would close the
   assumption.
3. **Chunking and pagination in `listCategoryTree`.** This is the last part of
   the listing that is checked by the table rather than proved. It has the
   lowest value, since the table already exercises it well.

## Consequences

- **If the proposal is accepted:**
  - The owner adds the `spec-lean` job (text in #607) in their own workflow
    pull request.
  - A worker adds the Renovate rule for the Lean toolchain.
  - `spec/lean/README.md` stops calling the work a pilot plan and becomes the
    maintenance note for the specification.
  - A change to covered behavior updates the model first, regenerates the
    table, and puts any changed theorem statement in front of the owner in the
    pull request body.
- **If expansion is chosen instead,** the next run starts with item 1 above.
- **If stopping is chosen,** a worker removes `spec/lean/`, the digest file and
  check, and `scripts/spec-lean.sh`. The table and the Jest suites stay as
  regression tests, and `CLAUDE.md`'s Specification Vectors Pattern is reworded
  or removed.
- **Owner decisions this proposal needs:**
  1. Continue and expand, continue narrowed, or stop.
  2. Whether and when to add the `spec-lean` job.
  3. Whether Renovate tracks the Lean toolchain, and at what cadence.
  4. Whether Lean goes into the devcontainer, so the owner can regenerate the
     table, or regeneration stays a worker task.
  5. Confirmation that every theorem statement in `spec/lean/README.md` says
     what the owner wants. This is the one success criterion that is still
     open.
