import CategoryTree.Theorems

/-!
# Order independence

Drive lists a level of folders in name order, so renaming a folder can change
the order of the tree without changing the tree. The theorems here say that the
answers do not change with it: any two well-formed listings of the same folders
give the same naming rules, the same subtrees (as sets), and the same
fingerprints. `categoryFolderSetHash` likewise depends only on which IDs it is
given, not on their order.

As in `Theorems.lean`, each statement has a plain-English reading above it.
-/

namespace CategoryTree

/-! ## Facts used by the proofs -/

theorem WellFormed.unique_ids {t : Tree} (h : WellFormed t) :
    ∀ {f f'}, f ∈ t → f' ∈ t → f.id = f'.id → f = f' := by
  induction h with
  | empty => simp
  | @add t g _ _ hfresh _ ih =>
    intro f f' hf hf' he
    rcases List.mem_append.mp hf with ht | hg <;>
      rcases List.mem_append.mp hf' with ht' | hg'
    · exact ih ht ht' he
    · rw [List.mem_singleton.mp hg'] at he; exact absurd (he ▸ mem_ids ht) hfresh
    · rw [List.mem_singleton.mp hg] at he; exact absurd (he ▸ mem_ids ht') hfresh
    · rw [List.mem_singleton.mp hg, List.mem_singleton.mp hg']

theorem ids_perm {t t' : Tree} (hp : t.Perm t') {x : Nat} : x ∈ ids t ↔ x ∈ ids t' :=
  (hp.map _).mem_iff

theorem mergeSort_eq_of_perm {a b : List Nat} (hp : a.Perm b) :
    a.mergeSort = b.mergeSort := by
  have trans : ∀ x y z : Nat, decide (x ≤ y) = true → decide (y ≤ z) = true →
      decide (x ≤ z) = true := by
    intro x y z h1 h2; simp at *; omega
  have total : ∀ x y : Nat, (decide (x ≤ y) || decide (y ≤ x)) = true := by
    intro x y; simp; omega
  refine List.Perm.eq_of_pairwise ?_ (List.pairwise_mergeSort trans total a)
    (List.pairwise_mergeSort trans total b)
    ((List.mergeSort_perm a _).trans (hp.trans (List.mergeSort_perm b _).symm))
  intro x y _ _ h1 h2; simp at h1 h2; omega

/-! ## The naming rule, read off the tree -/

theorem RuleOf.reorder {t t' : Tree} (hp : t.Perm t') {x : Nat} {r : Option String}
    (h : RuleOf t x r) : RuleOf t' x r := by
  induction h with
  | notInTree hx => exact .notInTree fun hm => hx ((ids_perm hp).mpr hm)
  | own hf he hr => exact .own (hp.mem_iff.mp hf) he hr
  | inherit hf he hr _ ih => exact .inherit (hp.mem_iff.mp hf) he hr ih

theorem RuleOf.unique {t : Tree} (hwf : WellFormed t) {x : Nat} {r r' : Option String}
    (h : RuleOf t x r) (h' : RuleOf t x r') : r = r' := by
  induction h generalizing r' with
  | notInTree hx =>
    cases h' with
    | notInTree => rfl
    | own hf he => exact absurd (he ▸ mem_ids hf) hx
    | inherit hf he => exact absurd (he ▸ mem_ids hf) hx
  | own hf he hr =>
    cases h' with
    | notInTree hx => exact absurd (he ▸ mem_ids hf) hx
    | own hf' he' hr' =>
      rw [hwf.unique_ids hf hf' (he.trans he'.symm)] at hr
      rw [hr] at hr'; exact hr'
    | inherit hf' he' hr' =>
      rw [hwf.unique_ids hf hf' (he.trans he'.symm), hr'] at hr; cases hr
  | inherit hf he hr _ ih =>
    cases h' with
    | notInTree hx => exact absurd (he ▸ mem_ids hf) hx
    | own hf' he' hr' =>
      rw [hwf.unique_ids hf hf' (he.trans he'.symm), hr'] at hr; cases hr
    | inherit hf' he' _ hp' =>
      rw [hwf.unique_ids hf hf' (he.trans he'.symm)] at ih
      exact ih hp'

theorem RuleOf.lift {t : Tree} {g : Folder} (hwf : WellFormed t) (hid : g.id ≠ root)
    (hfresh : g.id ∉ ids t) {y : Nat} {r : Option String} (h : RuleOf t y r)
    (hy : y ≠ g.id) : RuleOf (t ++ [g]) y r := by
  induction h with
  | notInTree hx =>
    refine .notInTree fun hm => ?_
    unfold ids at hm; rw [List.map_append] at hm
    rcases List.mem_append.mp hm with hm | hm
    · exact hx hm
    · simp at hm; exact hy hm
  | own hf he hr => exact .own (List.mem_append_left _ hf) he hr
  | @inherit x f r hf he hr _ ih =>
    refine .inherit (List.mem_append_left _ hf) he hr (ih ?_)
    intro hp
    rcases hwf.parent_ok hf with h | h
    · exact hid (hp ▸ h)
    · exact hfresh (hp ▸ h)

theorem ruleOf_effectiveRule {t : Tree} (hwf : WellFormed t) (x : Nat) :
    RuleOf t x (effectiveRule t x) := by
  induction hwf generalizing x with
  | empty => exact .notInTree (by simp [ids])
  | @add t g hwf hid hfresh hpar ih =>
    rw [effectiveRule_append]
    unfold ruleStep
    by_cases hx : x = g.id
    · subst hx
      have hg : g ∈ t ++ [g] := List.mem_append_right _ (List.mem_singleton_self _)
      simp only [↓reduceIte]
      cases hown : ownRule g with
      | some r => exact .own hg rfl hown
      | none =>
        exact .inherit hg rfl hown
          ((ih g.parent).lift hwf hid hfresh (parent_ne_self hid hfresh hpar))
    · simp only [hx, ↓reduceIte]
      exact (ih x).lift hwf hid hfresh hx

/-- In a well-formed tree, `effectiveRule` computes exactly the rule `RuleOf`
describes: the description of the nearest folder from `x` upward that has a
usable one. -/
theorem effectiveRule_spec {t : Tree} (hwf : WellFormed t) {x : Nat}
    {r : Option String} : RuleOf t x r ↔ effectiveRule t x = r :=
  ⟨fun h => (ruleOf_effectiveRule hwf x).unique hwf h, fun h => h ▸ ruleOf_effectiveRule hwf x⟩

/-! ## Reordering a tree -/

/-- Listing the same folders in another well-formed order does not change any
folder's naming rule. -/
theorem effectiveRule_reorder {t t' : Tree} (hwf : WellFormed t) (hwf' : WellFormed t')
    (hp : t.Perm t') (x : Nat) : effectiveRule t x = effectiveRule t' x :=
  ((effectiveRule_spec hwf').mp ((ruleOf_effectiveRule hwf x).reorder hp)).symm

theorem AtOrBelow.reorder {t t' : Tree} (hp : t.Perm t') {x y : Nat}
    (h : AtOrBelow t x y) : AtOrBelow t' x y := by
  induction h with
  | self => exact .self
  | child hf _ ih => exact .child (hp.mem_iff.mp hf) ih

/-- Listing the same folders in another well-formed order selects the same
folders as the subtree of `x`; only the order they come back in can differ. -/
theorem mem_subtree_reorder {t t' : Tree} (hwf : WellFormed t) (hwf' : WellFormed t')
    (hp : t.Perm t') {x : Nat} (hx : x ≠ root) {f : Folder} :
    f ∈ subtree t x ↔ f ∈ subtree t' x := by
  rw [mem_subtree hwf hx, mem_subtree hwf' hx]
  exact ⟨fun ⟨hf, hb⟩ => ⟨hp.mem_iff.mp hf, hb.reorder hp⟩,
    fun ⟨hf, hb⟩ => ⟨hp.mem_iff.mpr hf, hb.reorder hp.symm⟩⟩

/-- Listing the same folders in another well-formed order does not change any
folder's fingerprint, so reordering alone never triggers a re-evaluation. -/
theorem fingerprint_reorder {t t' : Tree} (hwf : WellFormed t) (hwf' : WellFormed t')
    (hp : t.Perm t') (x : Nat) : fingerprint t x = fingerprint t' x := by
  have hc : (childIds t x).Perm (childIds t' x) := ((hp.filter _).map _)
  simp only [fingerprint, effectiveRule_reorder hwf hwf' hp x, mergeSort_eq_of_perm hc]

/-! ## The category-folder set fingerprint -/

/-- Two lists of category-folder IDs give the same set fingerprint exactly when
one is a reordering of the other. Order never matters; adding, removing or
replacing an ID always changes it, and so does repeating one. -/
theorem folderSetKey_eq_iff (a b : List Nat) :
    folderSetKey a = folderSetKey b ↔ a.Perm b := by
  constructor
  · intro h
    have ha := List.mergeSort_perm a (fun x y => decide (x ≤ y))
    have hb := List.mergeSort_perm b (fun x y => decide (x ≤ y))
    unfold folderSetKey at h
    exact ha.symm.trans (h ▸ hb)
  · exact mergeSort_eq_of_perm

end CategoryTree
