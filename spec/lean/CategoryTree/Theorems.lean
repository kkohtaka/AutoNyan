import CategoryTree.Model

/-!
# Invariants of the category-folder tree

Each theorem has a plain-English reading right above it; the proofs below the
statements do not need to be read to know what was proved.
-/

namespace CategoryTree

/-! ## Facts about well-formed trees used by the proofs -/

theorem mem_ids {t : Tree} {f : Folder} (h : f ∈ t) : f.id ∈ ids t :=
  List.mem_map_of_mem h

theorem WellFormed.id_ne_root {t : Tree} (h : WellFormed t) :
    ∀ {f}, f ∈ t → f.id ≠ root := by
  induction h with
  | empty => simp
  | add _ hid _ _ ih =>
    intro f hf
    rcases List.mem_append.mp hf with hf | hf
    · exact ih hf
    · simp at hf; subst hf; exact hid

theorem mem_ids_append {t s : Tree} {a : Nat} (h : a ∈ ids t) : a ∈ ids (t ++ s) := by
  unfold ids at *; rw [List.map_append]; exact List.mem_append_left _ h

theorem WellFormed.parent_ok {t : Tree} (h : WellFormed t) :
    ∀ {f}, f ∈ t → f.parent = root ∨ f.parent ∈ ids t := by
  induction h with
  | empty => simp
  | add _ _ _ hpar ih =>
    intro f hf
    rcases List.mem_append.mp hf with hf | hf
    · exact (ih hf).imp id mem_ids_append
    · simp at hf; subst hf
      exact hpar.imp id mem_ids_append

/-- A new folder's parent is never the new folder itself. -/
theorem parent_ne_self {t : Tree} {g : Folder} (hid : g.id ≠ root)
    (hfresh : g.id ∉ ids t) (hpar : g.parent = root ∨ g.parent ∈ ids t) :
    g.parent ≠ g.id := by
  intro he
  rcases hpar with h | h
  · exact hid (he ▸ h)
  · exact hfresh (he ▸ h)

/-! ## `AtOrBelow` -/

theorem AtOrBelow.mono {t s : Tree} {x y : Nat} (h : AtOrBelow t x y) :
    AtOrBelow (t ++ s) x y := by
  induction h with
  | self => exact .self
  | child hf _ ih => exact .child (List.mem_append_left _ hf) ih

theorem AtOrBelow.of_fresh {t : Tree} {x y : Nat} (hy : y ∉ ids t)
    (h : AtOrBelow t x y) : y = x := by
  cases h with
  | self => rfl
  | child hf _ => exact absurd (mem_ids hf) hy

theorem AtOrBelow.root_only {t : Tree} {x y : Nat} (hwf : WellFormed t)
    (h : AtOrBelow t x y) (hy : y = root) : x = root := by
  cases h with
  | self => exact hy
  | child hf _ => exact absurd hy (hwf.id_ne_root hf)

/-- Adding a folder `g` adds no new path between folders that were already
there; it only puts `g` itself under its parent. -/
theorem AtOrBelow.of_append {t : Tree} {g : Folder} {x y : Nat}
    (hwf : WellFormed t) (hid : g.id ≠ root) (hfresh : g.id ∉ ids t)
    (hpar : g.parent = root ∨ g.parent ∈ ids t) (h : AtOrBelow (t ++ [g]) x y) :
    AtOrBelow t x y ∨ (y = g.id ∧ AtOrBelow t x g.parent) := by
  induction h with
  | self => exact Or.inl .self
  | @child f hf _ ih =>
    rcases List.mem_append.mp hf with hf | hf
    · rcases ih with ih | ⟨he, _⟩
      · exact Or.inl (.child hf ih)
      · rcases hwf.parent_ok hf with hp | hp
        · exact absurd (he ▸ hp) hid
        · exact absurd (he ▸ hp) hfresh
    · simp at hf; subst hf
      rcases ih with ih | ⟨he, _⟩
      · exact Or.inr ⟨rfl, ih⟩
      · exact absurd he (parent_ne_self hid hfresh hpar)

/-! ## Subtree -/

theorem subtree_append (t : Tree) (g : Folder) (x : Nat) :
    subtree (t ++ [g]) x = subtreeStep x (subtree t x) g := by
  simp [subtree, List.foldl_append]

theorem foldl_subtreeStep_sublist (x : Nat) :
    ∀ (t acc : Tree), (t.foldl (subtreeStep x) acc).Sublist (acc ++ t)
  | [], acc => by simp
  | f :: t, acc => by
    refine (foldl_subtreeStep_sublist x t _).trans ?_
    unfold subtreeStep
    split
    · simp
    · exact List.Sublist.append_left (List.sublist_cons_self f t) acc

/-- `subtree t x` keeps the folders in the order the tree lists them, so each
folder still comes after its parent. -/
theorem subtree_keeps_order (t : Tree) (x : Nat) : (subtree t x).Sublist t := by
  unfold subtree
  simpa using foldl_subtreeStep_sublist x t []

/-- In a well-formed tree, `subtree t x` holds exactly the folders that are `x`
itself or lie somewhere under `x`. Nothing else is selected and nothing is
missed, however deep the tree. -/
theorem mem_subtree {t : Tree} {x : Nat} {f : Folder}
    (hwf : WellFormed t) (hx : x ≠ root) :
    f ∈ subtree t x ↔ f ∈ t ∧ AtOrBelow t x f.id := by
  induction hwf generalizing f with
  | empty => simp [subtree]
  | @add t g hwf hid hfresh hpar ih =>
    -- The test the one-pass selection makes on `g` asks the right question.
    have hparent : g.parent ∈ ids (subtree t x) ↔ AtOrBelow t x g.parent := by
      constructor
      · intro hm
        obtain ⟨h, hh, he⟩ := List.mem_map.mp hm
        exact he ▸ (ih.mp hh).2
      · intro hb
        rcases hpar with hp | hp
        · exact absurd (AtOrBelow.root_only hwf hb hp) hx
        · obtain ⟨h, hh, he⟩ := List.mem_map.mp hp
          exact List.mem_map.mpr ⟨h, ih.mpr ⟨hh, he ▸ hb⟩, he⟩
    have hold : ∀ {f}, f ∈ t → (AtOrBelow (t ++ [g]) x f.id ↔ AtOrBelow t x f.id) :=
      fun hf => ⟨fun hb => (AtOrBelow.of_append hwf hid hfresh hpar hb).elim id
        (fun ⟨he, _⟩ => absurd (he ▸ mem_ids hf) hfresh), AtOrBelow.mono⟩
    have hnew : AtOrBelow (t ++ [g]) x g.id ↔ g.id = x ∨ AtOrBelow t x g.parent := by
      constructor
      · intro hb
        rcases AtOrBelow.of_append hwf hid hfresh hpar hb with hb | ⟨_, hb⟩
        · exact Or.inl (hb.of_fresh hfresh)
        · exact Or.inr hb
      · rintro (he | hb)
        · exact he ▸ .self
        · exact .child (List.mem_append_right _ (List.mem_singleton_self _)) hb.mono
    have hg_not : g ∉ t := fun hg => hfresh (mem_ids hg)
    rw [subtree_append]
    unfold subtreeStep
    constructor
    · intro hf
      split at hf
      · rcases List.mem_append.mp hf with hf | hf
        · obtain ⟨hf, hb⟩ := ih.mp hf
          exact ⟨List.mem_append_left _ hf, hb.mono⟩
        · simp at hf; subst hf
          refine ⟨List.mem_append_right _ (List.mem_singleton_self _), hnew.mpr ?_⟩
          rename_i hc
          exact hc.imp id hparent.mp
      · obtain ⟨hf, hb⟩ := ih.mp hf
        exact ⟨List.mem_append_left _ hf, hb.mono⟩
    · rintro ⟨hf, hb⟩
      rcases List.mem_append.mp hf with hf | hf
      · have hin := ih.mpr ⟨hf, (hold hf).mp hb⟩
        split
        · exact List.mem_append_left _ hin
        · exact hin
      · simp at hf; subst hf
        have hc : f.id = x ∨ f.parent ∈ ids (subtree t x) :=
          (hnew.mp hb).imp id hparent.mpr
        simp [hc]

/-! ## Naming rule -/

theorem effectiveRule_append (t : Tree) (g : Folder) (k : Nat) :
    effectiveRule (t ++ [g]) k = ruleStep (effectiveRule t) g k := by
  simp only [effectiveRule, List.foldl_append, List.foldl_cons, List.foldl_nil]
  rfl

theorem foldl_ruleStep_absent {k : Nat} :
    ∀ {t : Tree} (acc : Nat → Option String), k ∉ ids t → t.foldl ruleStep acc k = acc k
  | [], _, _ => rfl
  | f :: t, acc, hk => by
    have hne : k ≠ f.id := fun he => hk (by simp [ids, he])
    have hk' : k ∉ ids t := fun hm => hk (by simp [ids] at hm ⊢; exact Or.inr hm)
    simp only [List.foldl_cons]
    rw [foldl_ruleStep_absent _ hk']
    simp [ruleStep, hne]

theorem effectiveRule_absent {t : Tree} {k : Nat} (hk : k ∉ ids t) :
    effectiveRule t k = none :=
  foldl_ruleStep_absent _ hk

/-- The category root carries no naming rule, so a top-level category without
a description of its own has none. -/
theorem effectiveRule_root {t : Tree} (hwf : WellFormed t) :
    effectiveRule t root = none :=
  effectiveRule_absent fun hm => by
    obtain ⟨f, hf, he⟩ := List.mem_map.mp hm
    exact hwf.id_ne_root hf he

/-- In a well-formed tree, a folder's naming rule is its own description when
it has a usable one, and otherwise whatever rule its parent ends up with. So
the rule comes from the nearest folder upward that has a description. -/
theorem effectiveRule_folder {t : Tree} {f : Folder} (hwf : WellFormed t)
    (hf : f ∈ t) :
    effectiveRule t f.id = (ownRule f).or (effectiveRule t f.parent) := by
  induction hwf with
  | empty => simp at hf
  | @add t g hwf hid hfresh hpar ih =>
    simp only [effectiveRule_append, ruleStep]
    have hpg : g.parent ≠ g.id := parent_ne_self hid hfresh hpar
    rcases List.mem_append.mp hf with hf | hf
    · have hne : f.id ≠ g.id := fun he => hfresh (he ▸ mem_ids hf)
      have hpne : f.parent ≠ g.id := by
        intro he
        rcases hwf.parent_ok hf with hp | hp
        · exact hid (he ▸ hp)
        · exact hfresh (he ▸ hp)
      simp [hne, hpne, ih hf]
    · simp at hf; subst hf
      simp [hpg]

/-! ## Fingerprint -/

theorem childIds_append (t : Tree) (g : Folder) (x : Nat) :
    childIds (t ++ [g]) x = childIds t x ++ (if g.parent = x then [g.id] else []) := by
  unfold childIds
  by_cases h : g.parent = x <;> simp [h, List.filter_append]

/-- Adding a folder directly under `x` always changes `x`'s fingerprint, so
documents filed in `x` are looked at again: they may now belong in the new
subfolder. -/
theorem fingerprint_changes_on_new_child (t : Tree) (g : Folder) (x : Nat)
    (hg : g.parent = x) : fingerprint (t ++ [g]) x ≠ fingerprint t x := by
  intro he
  have hlen := congrArg (fun p => p.children.length) he
  simp [fingerprint, List.length_mergeSort, childIds_append, hg] at hlen

/-- Adding a folder anywhere else (not `x` itself and not directly under `x`)
leaves `x`'s fingerprint as it was, so it causes no needless re-evaluation. -/
theorem fingerprint_stable_elsewhere (t : Tree) (g : Folder) (x : Nat)
    (hid : g.id ≠ x) (hp : g.parent ≠ x) :
    fingerprint (t ++ [g]) x = fingerprint t x := by
  simp [fingerprint, childIds_append, hp, effectiveRule_append, ruleStep, Ne.symm hid]

end CategoryTree
