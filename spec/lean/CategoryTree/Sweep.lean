import CategoryTree.Order

/-!
# The sweeper and the classifier agree

The classifier stores a folder's fingerprint and naming rule when it files a
document; the sweeper compares them with the current tree to decide what to
send back. These theorems say what that comparison detects, and what it
does not.

As elsewhere, each statement has a plain-English reading above it.
-/

namespace CategoryTree

/-- A document the classifier has just filed in folder `y` is up to date for a
sweep that sees the same tree: both compute the same fingerprint, so the sweep
never sends a document straight back. This covers a re-organization that moves
the document too, since the classifier then stores the new folder's
fingerprint. -/
theorem filed_upToDate (t : Tree) (y : Nat) :
    sweepAction t y (some (fingerprint t y)) = .upToDate := by
  simp [sweepAction]

/-- A document filed in `x` under tree `t` is sent back by a sweep that sees
tree `t'` exactly when `x`'s naming rule differs between the two, or `x`'s
direct subfolders do (as a set; their order does not matter). -/
theorem reevaluate_iff (t t' : Tree) (x : Nat) :
    sweepAction t' x (some (fingerprint t x)) = .reevaluate ↔
      effectiveRule t x ≠ effectiveRule t' x ∨ ¬ (childIds t x).Perm (childIds t' x) := by
  have hkey := folderSetKey_eq_iff (childIds t x) (childIds t' x)
  unfold folderSetKey at hkey
  by_cases hfp : fingerprint t x = fingerprint t' x
  · have ⟨hr, hc⟩ : effectiveRule t x = effectiveRule t' x ∧
        (childIds t x).mergeSort = (childIds t' x).mergeSort := by
      simp only [fingerprint, Fingerprint.mk.injEq] at hfp; exact hfp
    simp [sweepAction, hfp, hr, hkey.mp hc]
  · have : ¬ (effectiveRule t x = effectiveRule t' x ∧
        (childIds t x).mergeSort = (childIds t' x).mergeSort) := by
      intro ⟨hr, hc⟩; exact hfp (by simp [fingerprint, hr, hc])
    simp only [sweepAction, hfp, ite_false, true_iff]
    by_cases hr : effectiveRule t x = effectiveRule t' x
    · exact Or.inr fun hp => this ⟨hr, hkey.mpr hp⟩
    · exact Or.inl hr

/-- When the naming rule of a document's folder has changed, the sweep sends
the document back, and the classifier renames it if it stays in that folder. -/
theorem rule_change_renames (t t' : Tree) (x : Nat)
    (h : effectiveRule t x ≠ effectiveRule t' x) :
    sweepAction t' x (some (fingerprint t x)) = .reevaluate ∧
      renameDue (some (effectiveRule t x)) t' x = true :=
  ⟨(reevaluate_iff t t' x).mpr (Or.inl h), by simp [renameDue, h]⟩

/-- A re-evaluated document keeps its name when it ends up under the rule its
name was made with: re-evaluation because of a new subfolder, or a move into a
subfolder that inherits the same rule, never rewords a name. -/
theorem same_rule_keeps_name (t t' : Tree) (x dest : Nat)
    (h : effectiveRule t' dest = effectiveRule t x) :
    renameDue (some (effectiveRule t x)) t' dest = false := by
  simp [renameDue, h]

/-- An uncategorized document is never sent back by a sweep that sees the tree
it was classified against. -/
theorem classified_not_due (t : Tree) :
    uncategorizedDue (some (folderSetKey (ids t))) t = false := by
  simp [uncategorizedDue]

/-- An uncategorized document classified against tree `t` is sent back by a
sweep that sees tree `t'` exactly when the two have different category folders
(by ID; their order does not matter). -/
theorem uncategorizedDue_iff (t t' : Tree) :
    uncategorizedDue (some (folderSetKey (ids t))) t' = true ↔ ¬ (ids t).Perm (ids t') := by
  simp only [uncategorizedDue, decide_eq_true_eq, ne_eq, Option.some.injEq]
  exact not_congr (folderSetKey_eq_iff _ _)

/-! ## What re-evaluation does not notice

The classifier offers a re-evaluated document its folder and everything below
it (`subtree`), each with its description. The fingerprint covers only the
folder's rule and its direct subfolders, so some changes to what the classifier
would see do not trigger a re-evaluation. That is the intended specification
(the owner's decision after run 4): re-evaluation follows the folder's own rule
and its direct subfolders, as a set, and nothing further down. The examples
below are proved, so the scope is pinned rather than assumed. -/

/-- Intended: a folder added two levels below `x` does not re-evaluate the
documents in `x`, although the classifier would offer it to them. (Documents in
the new folder's parent are re-evaluated.) -/
theorem deeper_folder_not_noticed :
    ∃ t t' x, WellFormed t ∧ WellFormed t' ∧
      sweepAction t' x (some (fingerprint t x)) = .upToDate ∧ subtree t x ≠ subtree t' x := by
  let t : Tree := [⟨1, 0, none⟩, ⟨2, 1, none⟩]
  let g : Folder := ⟨3, 2, none⟩
  refine ⟨t, t ++ [g], 1, ?_, ?_, ?_, by decide⟩
  · exact .add (.add .empty (by decide) (by decide) (by decide)) (by decide) (by decide) (by decide)
  · exact .add (.add (.add .empty (by decide) (by decide) (by decide)) (by decide) (by decide)
      (by decide)) (by decide) (by decide) (by decide)
  · rw [← fingerprint_stable_elsewhere t g 1 (by decide) (by decide)]
    exact filed_upToDate _ 1

/-- Intended: a description written on a subfolder of `x` does not re-evaluate
the documents in `x`, although the classifier would show it for that
destination. The subfolder's own rule is not `x`'s. -/
theorem subfolder_description_not_noticed :
    ∃ t t' x, WellFormed t ∧ WellFormed t' ∧
      sweepAction t' x (some (fingerprint t x)) = .upToDate ∧ subtree t x ≠ subtree t' x := by
  refine ⟨[⟨1, 0, none⟩, ⟨2, 1, none⟩], [⟨1, 0, none⟩, ⟨2, 1, some "rule"⟩], 1, ?_, ?_, ?_, by decide⟩
  · exact .add (.add .empty (by decide) (by decide) (by decide)) (by decide) (by decide) (by decide)
  · exact .add (.add .empty (by decide) (by decide) (by decide)) (by decide) (by decide) (by decide)
  · have : fingerprint [⟨1, 0, none⟩, ⟨2, 1, some "rule"⟩] 1 = fingerprint [⟨1, 0, none⟩, ⟨2, 1, none⟩] 1 := by
      simp [fingerprint, effectiveRule, ruleStep, childIds, ownRule, normalizeDescription]
    rw [← this]; exact filed_upToDate _ 1

/-- Intended: a description written on any category folder does not send
uncategorized documents back, although the classifier would see it. Only the
set of folder IDs counts. -/
theorem uncategorized_description_not_noticed :
    ∃ t t', t ≠ t' ∧ uncategorizedDue (some (folderSetKey (ids t))) t' = false :=
  ⟨[⟨1, 0, none⟩], [⟨1, 0, some "rule"⟩], by decide, by simp [uncategorizedDue, ids]⟩

end CategoryTree
