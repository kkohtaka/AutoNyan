# Lean specification of the category-folder tree

This is the Lean pilot from [ADR 0001](../../docs/adr/0001-move-daily-triage-to-orca.md)
(decision 10). It models the three pure functions in `src/shared` that the
classifier and the re-classification sweeper must agree on, proves a few
invariants about the model, and generates a table of cases that Jest checks the
TypeScript implementation against.

| TypeScript (`src/shared`)       | Lean (`CategoryTree/Model.lean`) |
| ------------------------------- | -------------------------------- |
| `listCategorySubtree`           | `subtree`                        |
| `resolveNamingRule`             | `effectiveRule`                  |
| `folderOrganizationFingerprint` | `fingerprint`                    |

No Mathlib; the project depends on the Lean core library only.

## Layout

- `CategoryTree/Model.lean`: the tree (a flat list of folders in tree order,
  each naming its parent, the same shape as `CategoryFolder[]`), what a
  well-formed tree is, and the three functions.
- `CategoryTree/Theorems.lean`: the invariants. Each statement has a plain
  English comment right above it; the proofs follow and do not need to be read
  to know what was proved.
- `CategoryTree/Vectors.lean` and `Main.lean`: the generator. It builds every
  tree shape up to three folders with several description patterns, a sample of
  four-folder trees, and a few hand-written trees, checks each one is
  well-formed, evaluates the model, and prints JSON.
- `../vectors/category-tree.json`: the generated table, committed so Jest runs
  without Lean installed. Folders are written as `[id, parentId, description]`.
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

`lake build --wfail` fails on any `sorry`, so a green build means every
statement is proved.

### Modeling choices to know when reading the theorems

- The model's fingerprint is the hash _input_ (the effective rule and the sorted
  direct-child IDs). The Jest suite checks the hashed implementation only for
  "same or different" between two trees, which is what the sweeper uses it for.
- Description normalization follows the implementation: trim whitespace, cap at
  500 characters, trim again. The generated descriptions use ASCII whitespace
  only, where Lean's and JavaScript's notions of whitespace agree.
- `listCategoryTree` (the Drive listing, the `_` prefix, the depth limit) is not
  modeled; the theorems assume its output is well-formed.

## Running it

The toolchain version is pinned in `lean-toolchain`; [elan](https://github.com/leanprover/elan)
downloads it on first use.

```bash
npm run spec:lean    # build and check the proofs, then regenerate the table
npm test --workspace=src/shared -- category-tree-vectors
```

After changing any of the three TypeScript functions, update the model if the
intended behavior changed, run `npm run spec:lean`, and commit the regenerated
table together with the change. A table that differs from what the model
generates means one of the two is out of date.

## Pilot plan

The pilot runs for 4 weeks or 6 worker runs, whichever comes first, and ends
with a review against the criteria below.

1. **Run 1 (this):** the model, the first invariants, the generator, the Jest
   check.
2. **Run 2:** order independence: the effective rule and the fingerprint do not
   depend on the order in which a well-formed tree lists its folders (the
   sorting the implementation does for this is currently checked by the table
   only), plus the set semantics of `categoryFolderSetHash`.
3. **Run 3:** state the naming rule the way the owner thinks about it, "the
   description of the nearest folder on the way up", and prove the step-wise
   definition equal to it; tie the well-formedness hypothesis to the producer
   by modeling how `listCategoryTree` assembles its levels.
4. **Run 4:** the sweeper's decision of which documents to re-evaluate, as a
   function of stored and current fingerprints, and the theorem that the
   classifier and the sweeper reach the same answer for the same tree.
5. **Run 5:** buffer for whatever runs 2-4 surface (a discrepancy found by the
   table, a theorem the owner wants restated), and CI hardening.
6. **Run 6:** review against the criteria and a follow-up ADR that continues,
   narrows, or stops the pilot.

Draft success criteria: the owner can confirm every theorem statement means
what they want without reading a proof; the table catches deliberate bugs in the
modeled functions; a small change to a modeled function costs a worker run no
more than one extra step in Lean. Draft stop criteria: proofs need repair after
routine TypeScript changes, or the theorems stop matching how the owner
describes the behavior. If the pilot stops, the table and the Jest suite stay as
ordinary tests.
