# Lean specification of the category-folder tree

This is the Lean pilot from [ADR 0001](../../docs/adr/0001-move-daily-triage-to-orca.md)
(decision 10). It models the category-tree functions in `src/shared` that the
classifier and the re-classification sweeper must agree on, proves a few
invariants about the model, and generates a table of cases that Jest checks the
TypeScript implementation against.

| TypeScript (`src/shared`)       | Lean (`CategoryTree/Model.lean`) |
| ------------------------------- | -------------------------------- |
| `listCategorySubtree`           | `subtree`                        |
| `resolveNamingRule`             | `effectiveRule`                  |
| `folderOrganizationFingerprint` | `fingerprint`                    |
| `categoryFolderSetHash`         | `folderSetKey`                   |
| `listCategoryTree`              | `listCategoryTree`               |

No Mathlib; the project depends on the Lean core library only.

## Layout

- `CategoryTree/Model.lean`: the tree (a flat list of folders in tree order,
  each naming its parent, the same shape as `CategoryFolder[]`), what a
  well-formed tree is, the functions, `RuleOf` (the naming rule stated directly
  in terms of the tree), and Drive as `listCategoryTree` sees it.
- `CategoryTree/Theorems.lean`, `CategoryTree/Order.lean` and
  `CategoryTree/Listing.lean`: the invariants; the second file is about order
  independence, the third about the listing from Drive. Each statement has a plain English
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
- `../vectors/category-tree.json`: the generated table, committed so Jest runs
  without Lean installed. Folders are written as `[id, parentId, description]`.
  Its sections: `queries` (subtree and naming rule per folder),
  `fingerprintPairs` (does a change to the tree change a folder's fingerprint),
  `reorderings` (other listings of a tree must give the same answers),
  `folderSets` (do two ID lists give the same set fingerprint) and `listings`
  (a Drive as `[id, parentId, name, description]` and the tree listed from it as
  `[id, parentId, description, path]`). The Jest suite serves each Drive
  through a fake `files.list` that answers two folders per page.
- `src/shared/category-tree-vectors.test.ts`: the Jest suite that reads the
  table.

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

`lake build --wfail` fails on any `sorry`, so a green build means every
statement is proved.

### Modeling choices to know when reading the theorems

- The model's fingerprints are the hash _inputs_ (the effective rule and the
  sorted direct-child IDs; the sorted folder IDs). The Jest suite checks the
  hashed implementation only for "same or different", which is what the sweeper
  uses them for. The set fingerprint joins IDs with commas before hashing; that
  loses nothing because Drive IDs are never empty and contain no comma.
- The set fingerprint counts repeats: a list with an ID twice differs from the
  list with it once, although the documentation calls it a set. The classifier
  and the sweeper pass IDs from one tree listing, which has no repeats, so this
  never matters in practice.
- Description normalization follows the implementation: trim whitespace, cap at
  500 characters, trim again. The generated descriptions use ASCII whitespace
  only, where Lean's and JavaScript's notions of whitespace agree.
- Drive is modeled as a list of folders in which each folder comes after its
  parent (`WellFormed (driveTree d)`). That is no restriction for a folder tree
  without cycles: listing it level by level gives such a list, with each
  parent's children in the order Drive returns them.
- The model states the listing as a walk: each folder, then what lies below it.
  The implementation reaches the same list another way, fetching one level at a
  time in queries of at most 25 parents, page by page, and arranging the result
  afterwards. That this gives the walk's answer is checked by the `listings`
  section, not proved. The `trashed` and folder-type filters of the query are
  not modeled either; the fake Drive holds folders only.

## Running it

The toolchain version is pinned in `lean-toolchain`; [elan](https://github.com/leanprover/elan)
downloads it on first use.

```bash
npm run spec:lean    # build and check the proofs, then regenerate the table
npm test --workspace=src/shared -- category-tree-vectors
```

After changing any of the modeled TypeScript functions, update the model if the
intended behavior changed, run `npm run spec:lean`, and commit the regenerated
table together with the change. A table that differs from what the model
generates means one of the two is out of date.

## What the table catches

Deliberate bugs put into the TypeScript functions, kept as evidence for the
pilot review. Each one fails the Jest suite against the current table.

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
   closes the gap between the earlier theorems and real listings. Its
   level-by-level fetching is checked by the table rather than proved (see the
   modeling choices).
4. **Run 4:** the sweeper's decision of which documents to re-evaluate, as a
   function of stored and current fingerprints, and the theorem that the
   classifier and the sweeper reach the same answer for the same tree.
5. **Run 5:** buffer for whatever runs 2-4 surface (a discrepancy found by the
   table, a theorem the owner wants restated), and CI hardening. A candidate if
   nothing else comes up: prove that fetching level by level gives the walk's
   answer.
6. **Run 6:** review against the criteria and a follow-up ADR that continues,
   narrows, or stops the pilot.

Draft success criteria: the owner can confirm every theorem statement means
what they want without reading a proof; the table catches deliberate bugs in the
modeled functions; a small change to a modeled function costs a worker run no
more than one extra step in Lean. Draft stop criteria: proofs need repair after
routine TypeScript changes, or the theorems stop matching how the owner
describes the behavior. If the pilot stops, the table and the Jest suite stay as
ordinary tests.
