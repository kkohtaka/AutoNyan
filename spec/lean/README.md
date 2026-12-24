# Lean specification of the category-folder tree

This is the Lean pilot from [ADR 0001](../../docs/adr/0001-move-daily-triage-to-orca.md)
(decision 10). It models the category-tree functions in `src/shared` that the
classifier and the re-classification sweeper must agree on, proves a few
invariants about the model, and generates a table of cases that Jest checks the
TypeScript implementation against.

The pilot's six runs are done. Its review and the decision that followed are
in [ADR 0002](../../docs/adr/0002-lean-pilot-review.md): continue in a narrowed
form, keeping and maintaining this specification, adding the `spec-lean` CI
job, and modeling more only on demand.

| TypeScript                                                      | Lean (`CategoryTree/Model.lean`)   |
| --------------------------------------------------------------- | ---------------------------------- |
| `listCategorySubtree`                                           | `subtree`                          |
| `resolveNamingRule`                                             | `effectiveRule`                    |
| `folderOrganizationFingerprint`                                 | `fingerprint`                      |
| `categoryFolderSetHash`                                         | `folderSetKey`                     |
| `listCategoryTree`                                              | `listCategoryTree`, `listByLevels` |
| the sweeper's choice per filed document (`sweepFiledDocuments`) | `sweepAction`                      |
| the classifier's rename decision (`reorganizeDocument`)         | `renameDue`                        |
| the Uncategorized sweep's folder-set comparison                 | `uncategorizedDue`                 |

The first five live in `src/shared`; the last three in the
re-classification sweeper and the file classifier.

No Mathlib; the project depends on the Lean core library only.

## Layout

- `CategoryTree/Model.lean`: the tree (a flat list of folders in tree order,
  each naming its parent, the same shape as `CategoryFolder[]`), what a
  well-formed tree is, the functions, `RuleOf` (the naming rule stated directly
  in terms of the tree), Drive as `listCategoryTree` sees it, and the
  re-evaluation decisions of the sweeper and the classifier.
- `CategoryTree/Theorems.lean`, `CategoryTree/Order.lean`,
  `CategoryTree/Listing.lean`, `CategoryTree/Levels.lean` and
  `CategoryTree/Sweep.lean`: the invariants; the second file is about order
  independence, the third about the listing from Drive, the fourth about how
  the implementation fetches it, the fifth about when the sweeper and the
  classifier agree. `Levels.lean` also holds the level-by-level procedure
  itself (`listByLevels`). Each
  statement has a plain English
  comment right above it; the proofs follow and do not need to be read to know
  what was proved.
- `CategoryTree/Vectors.lean` and `Main.lean`: the generator. It builds every
  tree shape up to three folders with several description patterns, a sample of
  four-folder trees, and a few hand-written trees, checks each one is
  well-formed, evaluates the model, and prints JSON. It also lists every shape
  up to four folders in other well-formed orders (level by level, and with
  siblings reversed), compares every list of up to three folder IDs with every
  other for the set fingerprint, and lists Drives: every shape up to four
  folders with no, the first or the last folder ignored, plus a chain five
  levels deep, a branching tree with an ignored folder in the middle, a level of
  30 parents (more than one query), and siblings Drive returns out of ID order.
  For sweeps it takes every shape up to three folders with rules on alternate
  folders and changes each folder in turn: a subfolder added, one added two
  levels down, a folder added elsewhere, its description set or blanked, its
  parent's description set, moved to the top level, removed when a leaf, and
  the whole tree relisted in another order. It stops with an error if a
  generated Drive's level-by-level listing differs from the walk, which the
  proof rules out.
- `../vectors/category-tree.json`: the generated table, committed so Jest runs
  without Lean installed. Folders are written as `[id, parentId, description]`.
  Its sections: `queries` (subtree and naming rule per folder),
  `fingerprintPairs` (does a change to the tree change a folder's fingerprint),
  `reorderings` (other listings of a tree must give the same answers),
  `folderSets` (do two ID lists give the same set fingerprint) and `listings`
  (a Drive as `[id, parentId, name, description]` and the tree listed from it as
  `[id, parentId, description, path]`) and `sweeps` (a tree before and after
  a change, whether the Uncategorized sweep is due, and for a document filed in
  each folder under the old tree, with and without a stored fingerprint:
  `[folderId, fingerprinted, action, renames]`, where `renames` says for each
  folder the classifier may file it in whether it renames it there). The Jest
  suite serves each Drive through a fake `files.list` that answers two folders
  per page.
- `../vectors/category-tree.sources`: a SHA-256 digest of every Lean source
  and of the table, written with the table by `npm run spec:lean`
  (`scripts/spec-lean.sh`). Jest recomputes them, so a model edited without
  regenerating, a new Lean file, or a table edited by hand fails without Lean
  installed.
- `category-tree-vectors.test.ts` in the re-classification sweeper: every
  section except `sweeps`, run against the `src/shared` functions as the
  functions import them, plus the digest check.
- `sweep-vectors.test.ts` in the re-classification sweeper and in the file
  classifier: the `sweeps` section, run against `sweepFiledDocuments` and
  `reorganizeDocument` with Firestore, Pub/Sub, Drive and Gemini faked.

All three suites sit in function workspaces, so CI's existing per-function
test matrix runs them; only checking the proofs and regenerating the table
needs Lean.

## What is proved

Read with these words: a tree is _well-formed_ when it was built by adding
folders one at a time, each with a new ID and with a parent that is the
category root or a folder added earlier. That is the order the level-by-level
Drive listing produces.

- `mem_subtree`: in a well-formed tree, the subtree of a folder `x` holds
  exactly `x` and the folders somewhere under it.
- `subtree_keeps_order`: the subtree keeps the tree's order, so a parent still
  comes before its children.
- `effectiveRule_folder`: a folder's naming rule is its own description when it
  has a usable one (non-blank after trimming), otherwise its parent's rule.
- `effectiveRule_root`: the category root has no rule.
- `fingerprint_changes_on_new_child`: adding a folder directly under `x`
  changes `x`'s fingerprint.
- `fingerprint_stable_elsewhere`: adding a folder anywhere else leaves `x`'s
  fingerprint unchanged.
- `effectiveRule_spec`: the rule `effectiveRule` computes is exactly the one
  `RuleOf` describes: the description of the nearest folder from `x` upward
  that has a usable one, and no rule when no such folder exists.
- `effectiveRule_reorder`, `mem_subtree_reorder`, `fingerprint_reorder`:
  listing the same folders in another well-formed order (siblings in another
  order, levels interleaved differently) changes no naming rule, no subtree's
  membership and no fingerprint. Only the order a subtree comes back in follows
  the listing.
- `folderSetKey_eq_iff`: two lists of category-folder IDs give the same set
  fingerprint exactly when one is a reordering of the other.
- `mem_listCategoryTree`: a folder is listed exactly when Drive has it at most
  three levels below the category root and no folder on the way down, itself
  included, has a name starting with `_`.
- `listCategoryTree_wellFormed`: when Drive's folders form a tree (one parent
  each, no cycles), the listing is a well-formed tree. Every theorem above
  that assumes a well-formed tree therefore holds for the trees the classifier
  and the sweeper actually get.
- `listByLevels_eq`: when Drive's folders form a tree, fetching them level by
  level (the root's children, then their children, then theirs), grouping by
  parent and putting each parent before its subtree gives exactly
  `listCategoryTree`: the same folders in the same order. That is how the
  implementation builds the list, so the two theorems above hold for it.

The sweep theorems (`Sweep.lean`) speak of a document the classifier filed in
folder `x` under one tree, seen by a sweep under another:

- `filed_upToDate`: a sweep that sees the tree the classifier filed against
  leaves the document alone, including after a move, since the classifier then
  stores the new folder's fingerprint.
- `reevaluate_iff`: the sweep sends the document back exactly when `x`'s
  naming rule changed or `x`'s direct subfolders changed as a set.
- `rule_change_renames`: when `x`'s rule changed, the document is sent back,
  and the classifier renames it if it stays in `x`.
- `same_rule_keeps_name`: the classifier renames a re-evaluated document only
  when the rule where it ends up differs from the one its name was made under.
- `classified_not_due`, `uncategorizedDue_iff`: an uncategorized document is
  sent back exactly when the set of category folder IDs changed.
- `deeper_folder_not_noticed`, `subfolder_description_not_noticed`,
  `uncategorized_description_not_noticed`: intended, not re-evaluated. A folder
  added two levels down, a description written on a subfolder, or, for an
  uncategorized document, a description written on any folder changes what
  the classifier would see, and by design does not send the document back
  (see the intended scope below).

`lake build --wfail` fails on any `sorry`, so a green build means every
statement is proved.

### Modeling choices to know when reading the theorems

- The model's fingerprints are the hash _inputs_ (the effective rule and the
  sorted direct-child IDs; the sorted folder IDs). The Jest suite checks the
  hashed implementation only for "same or different", which is what the sweeper
  uses them for. The set fingerprint joins IDs with commas before hashing; that
  loses nothing because Drive IDs are never empty and contain no comma.
- The set fingerprint counts repeats: a list with an ID twice differs from the
  list with it once. Its doc comment says so. The classifier and the sweeper
  pass IDs from one tree listing, which has no repeats, so this never matters
  in practice.
- Description normalization follows the implementation: trim whitespace, cap at
  500 characters, trim again. The generated descriptions use ASCII whitespace
  only, where Lean's and JavaScript's notions of whitespace agree.
- Drive is modeled as a list of folders in which each folder comes after its
  parent (`WellFormed (driveTree d)`). That is no restriction for a folder tree
  without cycles: listing it level by level gives such a list, with each
  parent's children in the order Drive returns them.
- The model states the listing as a walk: each folder, then what lies below it.
  The implementation fetches one level at a time and arranges the result
  afterwards; `listByLevels` models that and `listByLevels_eq` proves it equal
  to the walk. Splitting a level into queries of at most 25 parents and reading
  each answer page by page are not modeled: every parent's children come back
  in one query, so grouping by parent undoes the split. The `listings` section
  checks that part. The `trashed` and folder-type filters of the query are not
  modeled either; the fake Drive holds folders only.
- The sweep model covers the decision taken from the stored fields and the
  tree. The sweeper's further checks (the file is gone, was moved or renamed by
  hand, or has no stored text) only ever skip a document and record the
  fingerprint; the sweep vectors keep every file where the pipeline left it so
  that they never apply. The per-sweep limit is not modeled; the Jest suite
  sets it above the number of documents.
- A document without a stored fingerprint is never renamed, whatever rule hash
  it carries (`renameDue none`). The sweep vectors give such documents a stale
  rule hash to check that it is ignored.

### Intended scope of re-evaluation

A filed document is re-evaluated when its folder's own effective naming rule
changes, or when the set of its folder's direct subfolders changes; nothing
else. An uncategorized document is re-evaluated when the set of category folder
IDs changes; names and descriptions do not count. This is narrower than what
the classifier looks at once a document is re-evaluated (its folder and
everything below it, each with its description), and that is the owner's
decision after run 4, not an oversight: the three `_not_noticed` theorems and
the `add-grandchild` and `describe-folder` sweeps pin it. Widening it would
start with the model.

### The sweeper's last write

Run 4 found a lost update: the sweeper records the folder's fingerprint after
publishing, and if the classifier had already moved the document and stored
its new folder's fingerprint, that write replaced it and the next sweep
re-evaluated the document once more. The sweeper now makes that write in a
transaction, and only while the document is still filed in the folder it
swept. A document the classifier left in place, or one it failed on, still gets
the fingerprint, so a document is still republished at most once per change.
This is a timing property outside the model; a unit test of the sweeper covers
it.

## Running it

The toolchain version is pinned in `lean-toolchain`; [elan](https://github.com/leanprover/elan)
downloads it on first use.

Regenerating the table is a worker task: Lean is installed on the worker host,
not in the devcontainer (ADR 0002, follow-up 2). The digest check in CI says
when a change needs regeneration. Renovate proposes Lean and elan updates
together, once a quarter and without automerge, because an update can need
proofs repaired before it merges (follow-up 1).

```bash
npm run spec:lean    # check the proofs, regenerate the table and its digests
npx jest category-tree-vectors sweep-vectors   # the implementation against the table
```

After changing any of the modeled TypeScript functions, update the model if the
intended behavior changed, run `npm run spec:lean`, and commit the regenerated
table and `category-tree.sources` together with the change. A table that
differs from what the model generates means one of the two is out of date. The
suites import `src/shared` through its compiled output, so rebuild it
(`npm run build --workspace=src/shared`) before running them against a change
there.

## What the table catches

Deliberate bugs put into the TypeScript functions, kept as evidence for the
pilot review. Each one fails the Jest suites against the current table.

| Bug                                                                         | Failing tests | Section that catches it  |
| --------------------------------------------------------------------------- | ------------- | ------------------------ |
| Subtree selects only direct children                                        | 281           | `queries`                |
| No trim after the 500-character cap                                         | 1             | `queries`                |
| Fingerprint without sorting the child IDs                                   | 42            | `reorderings`            |
| Fingerprint includes each child's list position                             | 54            | `reorderings`            |
| Subtree stops at the first folder outside it (assumes one contiguous block) | 90            | `queries`, `reorderings` |
| Set fingerprint without sorting                                             | 30            | `folderSets`             |
| Set fingerprint drops repeated IDs                                          | 33            | `folderSets`             |
| Listing does not skip `_` folders                                           | 66            | `listings`               |
| Listing skips names with `_` anywhere, not only first                       | 73            | `listings`               |
| Listing goes four levels deep                                               | 4             | `listings`               |
| Listing takes every folder's parent to be the query's first                 | 18            | `listings`               |
| Listing reads only the first page of each answer                            | 23            | `listings`               |
| Listing drops one parent from each query of 25                              | 1             | `listings`               |
| Listing returns level by level instead of each folder then its subtree      | 31            | `listings`               |
| Listing keeps an empty description                                          | 81            | `listings`               |
| Sweeper compares the rule hash instead of the fingerprint                   | 284           | `sweeps`                 |
| Sweeper adopts a document even where the folder has subfolders              | 218           | `sweeps`                 |
| Sweeper never adopts                                                        | 280           | `sweeps`                 |
| Sweeper adopts without recording the current rule                           | 280           | `sweeps`                 |
| Sweeper sends the stored rule for an unfingerprinted document               | 218           | `sweeps`                 |
| Fingerprint ignores subfolders                                              | 90            | `sweeps`                 |
| Fingerprint uses the folder's own description, not the inherited rule       | 53            | `sweeps`                 |
| Fingerprint without sorting the child IDs                                   | 2             | `sweeps`                 |
| Classifier compares with the current folder's rule, not the destination's   | 29            | `sweeps`                 |
| Classifier renames whenever a rule hash is sent                             | 149           | `sweeps`                 |
| Classifier records the old folder's fingerprint on a move                   | 543           | `sweeps`                 |
| Model edited (a comment line) without regenerating the table                | 1             | digests                  |
| New Lean file without regenerating the table                                | 1             | digests                  |
| Table edited by hand (one space added)                                      | 1             | digests                  |

No order-dependent bug was tried for the naming rule: the implementation looks
folders up by ID, so the listing order cannot reach it short of a rewrite.

## Pilot plan

The pilot runs for 4 weeks or 6 worker runs, whichever comes first, and ends
with a review against the criteria below.

1. **Run 1 (done):** the model, the first invariants, the generator, the Jest
   check.
2. **Run 2 (done):** order independence of the naming rule, the subtree and
   the fingerprint, and the semantics of `categoryFolderSetHash`. The naming
   rule as "the description of the nearest folder on the way up" (`RuleOf`),
   planned for run 3, came with it, since the order proofs go through it.
3. **Run 3 (done):** `listCategoryTree` with the `_` prefix and the depth
   limit: which folders it lists, and that its output is well-formed, which
   closes the gap between the earlier theorems and real listings.
4. **Run 4 (done):** the sweeper's decision per filed document and the
   classifier's rename decision, the theorems that they agree (a just-filed
   document is never sent straight back; a document is re-evaluated exactly
   when its folder's rule or direct subfolders changed; it is renamed exactly
   when the rule where it ends up differs), and proved examples of what the
   trigger does not notice. The table is checked against the real sweeper and
   classifier in their own workspaces.
5. **Run 5 (done):** the owner kept the re-evaluation trigger as it is, and it
   is now written down as the intended scope here, in the three
   `_not_noticed` theorems and in the fingerprint doc comments. The sweeper's
   post-publish fingerprint write no longer overwrites the classifier's. The
   whole table now runs in CI's existing per-function tests, with digests that
   catch a stale table without Lean. `listByLevels_eq` proves the level-by-level
   fetching equal to the walk.
6. **Run 6 (done):** the review against the criteria below and a follow-up
   ADR, [ADR 0002](../../docs/adr/0002-lean-pilot-review.md). The owner chose
   to continue in a narrowed form; its open follow-ups are listed there.

Draft success criteria: the owner can confirm every theorem statement means
what they want without reading a proof; the table catches deliberate bugs in the
modeled functions; a small change to a modeled function costs a worker run no
more than one extra step in Lean. Draft stop criteria: proofs need repair after
routine TypeScript changes, or the theorems stop matching how the owner
describes the behavior. If the pilot stops, the table and the Jest suite stay as
ordinary tests.
