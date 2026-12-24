import CategoryTree.Listing

/-!
# Fetching level by level gives the walk

`listCategoryTree` in the model is a walk: each folder, then what lies below
it. The implementation reaches its answer another way, to keep the number of
Drive calls fixed: it asks for all the folders of one level at once (the
children of every folder found on the level above), three times, then groups
what came back by parent and arranges it, each parent followed by its subtree.
This file models that procedure and proves it gives the walk's list.

Splitting a level's query into chunks of at most 25 parents and reading the
answer page by page are not modeled: each parent's children come back in one
chunk, in Drive's order, so grouping by parent undoes the splitting. The
`listings` section of the table checks that part.
-/

namespace CategoryTree

/-! ## The procedure -/

/-- What one level's query returns: the folders, in Drive's order, whose parent
is one of `parents`, without those whose name starts with `_`. -/
def queryLevel (d : Drive) (parents : List Nat) : Drive :=
  d.filter fun f => decide (f.parent ∈ parents) && !f.ignored

/-- The parents the query for level `k + 1` names: the category root for the
first level, then the folders the previous query returned. -/
def levelParents (d : Drive) : Nat → List Nat
  | 0 => [root]
  | k + 1 => (queryLevel d (levelParents d k)).map (·.id)

/-- Everything the `maxCategoryDepth` queries return, one level after another. -/
def fetched (d : Drive) : Drive :=
  (List.range maxCategoryDepth).flatMap fun k => queryLevel d (levelParents d k)

/-- The arrangement: `p`'s children in the order they were fetched, each
followed by its own arrangement. The fuel stands for the depth limit; nothing
deeper was fetched, so the implementation needs none. -/
def arrange (fs : Drive) : Nat → Nat → Tree
  | 0, _ => []
  | n + 1, p => (fs.filter (·.parent == p)).flatMap fun f => f.toFolder :: arrange fs n f.id

/-- The tree as the implementation builds it. -/
def listByLevels (d : Drive) : Tree := arrange (fetched d) maxCategoryDepth root

/-! ## Depth is unique in a well-formed Drive -/

theorem VisiblePath.snoc {d : Drive} {p : Nat} {g f : DriveFolder} {k : Nat}
    (h : VisiblePath d p g k) (hf : f ∈ d) (hi : f.ignored = false) (hp : f.parent = g.id) :
    VisiblePath d p f (k + 1) := by
  induction h with
  | child hg hgi hgp => exact .down hg hgi hgp (.child hf hi hp)
  | down hg hgi hgp _ ih => exact .down hg hgi hgp (ih hp)

/-- The last step of a path: `f` hangs directly under `p`, or under a folder
`g` one level higher up. -/
theorem VisiblePath.last {d : Drive} {p : Nat} {f : DriveFolder} {k : Nat}
    (h : VisiblePath d p f k) :
    f ∈ d ∧ f.ignored = false ∧
      ((k = 1 ∧ f.parent = p) ∨
        ∃ j g, k = j + 1 ∧ g.id = f.parent ∧ VisiblePath d p g j) := by
  induction h with
  | child hf hi hp => exact ⟨hf, hi, .inl ⟨rfl, hp⟩⟩
  | down hg hgi hgp hrest ih =>
    obtain ⟨hf, hi, hcase⟩ := ih
    refine ⟨hf, hi, .inr ?_⟩
    rcases hcase with ⟨rfl, hp⟩ | ⟨j, g', rfl, hg', hpath⟩
    · exact ⟨1, _, rfl, hp.symm, .child hg hgi hgp⟩
    · exact ⟨j + 1, g', rfl, hg', .down hg hgi hgp hpath⟩

theorem VisiblePath.pos {d : Drive} {p : Nat} {f : DriveFolder} {k : Nat}
    (h : VisiblePath d p f k) : 1 ≤ k := by
  cases h <;> omega

theorem eq_of_id_eq {d : Drive} (hnd : (d.map (·.id)).Nodup) :
    ∀ {a b : DriveFolder}, a ∈ d → b ∈ d → a.id = b.id → a = b := by
  induction d with
  | nil => simp
  | cons x xs ih =>
    intro a b ha hb hab
    simp only [List.map_cons, List.nodup_cons, List.mem_map] at hnd
    obtain ⟨hx, hxs⟩ := hnd
    rcases List.mem_cons.mp ha with rfl | ha' <;> rcases List.mem_cons.mp hb with rfl | hb'
    · rfl
    · exact absurd ⟨b, hb', hab.symm⟩ hx
    · exact absurd ⟨a, ha', hab⟩ hx
    · exact ih hxs ha' hb' hab

theorem driveTree_ids (d : Drive) : ids (driveTree d) = d.map (·.id) := by
  simp [ids, driveTree, Function.comp_def]

/-- In a well-formed Drive, a folder lies at one depth below the root only. -/
theorem VisiblePath.depth_unique {d : Drive} (hwf : WellFormed (driveTree d)) :
    ∀ {a b : Nat} {f : DriveFolder}, VisiblePath d root f a → VisiblePath d root f b → a = b := by
  have hnd : (d.map (·.id)).Nodup := driveTree_ids d ▸ hwf.nodup
  have hroot : ∀ g ∈ d, g.id ≠ root := fun g hg => by
    simpa using hwf.id_ne_root (mem_driveTree hg)
  intro a
  induction a with
  | zero => intro _ _ h; exact absurd h.pos (by omega)
  | succ a ih =>
    intro b f ha hb
    obtain ⟨_, _, ca⟩ := ha.last
    obtain ⟨_, _, cb⟩ := hb.last
    rcases ca with ⟨ha1, hpa⟩ | ⟨ja, ga, hja, hga, hpa⟩ <;>
      rcases cb with ⟨hb1, hpb⟩ | ⟨jb, gb, hjb, hgb, hpb⟩
    · omega
    · exact absurd (hgb.trans hpa) (hroot gb hpb.mem)
    · exact absurd (hga.trans hpb) (hroot ga hpa.mem)
    · have := eq_of_id_eq hnd hpa.mem hpb.mem (hga.trans hgb.symm)
      subst this
      obtain rfl : ja = a := by omega
      have := ih hpa hpb
      omega

/-! ## What the levels hold -/

theorem mem_queryLevel {d : Drive} {ps : List Nat} {f : DriveFolder} :
    f ∈ queryLevel d ps ↔ f ∈ d ∧ f.parent ∈ ps ∧ f.ignored = false := by
  simp [queryLevel]

/-- The parents named by the query for level `k + 1` are the root when `k = 0`,
and otherwise the folders `k` levels below the root. -/
theorem mem_levelParents {d : Drive} :
    ∀ {k : Nat} {y : Nat}, y ∈ levelParents d k ↔
      (k = 0 ∧ y = root) ∨ ∃ f, f.id = y ∧ VisiblePath d root f k
  | 0, y => by
    simp only [levelParents, List.mem_singleton, true_and]
    constructor
    · exact .inl
    · rintro (h | ⟨_, _, hp⟩)
      · exact h
      · exact absurd hp.pos (by omega)
  | k + 1, y => by
    simp only [levelParents, List.mem_map, mem_queryLevel, Nat.add_one_ne_zero, false_and,
      false_or]
    constructor
    · rintro ⟨f, ⟨hf, hpk, hi⟩, rfl⟩
      rcases mem_levelParents.mp hpk with ⟨rfl, hr⟩ | ⟨g, hg, hpath⟩
      · exact ⟨f, rfl, .child hf hi hr⟩
      · exact ⟨f, rfl, hpath.snoc hf hi hg.symm⟩
    · rintro ⟨f, rfl, hpath⟩
      obtain ⟨hf, hi, hcase⟩ := hpath.last
      refine ⟨f, ⟨hf, ?_, hi⟩, rfl⟩
      rcases hcase with ⟨hk, hp⟩ | ⟨j, g, hj, hg, hgpath⟩
      · exact mem_levelParents.mpr (.inl ⟨by omega, hp⟩)
      · exact mem_levelParents.mpr (.inr ⟨g, hg ▸ rfl, by
          have : j = k := by omega
          exact this ▸ hgpath⟩)

/-- Folder `p` is named in the query for exactly one level: the root in the
first, a folder found `k` levels down in the query for level `k + 1`. -/
theorem levelParents_unique {d : Drive} (hwf : WellFormed (driveTree d)) {p k j : Nat}
    (hk : p ∈ levelParents d k) (hj : p ∈ levelParents d j) : k = j := by
  have hroot : ∀ g ∈ d, g.id ≠ root := fun g hg => by
    simpa using hwf.id_ne_root (mem_driveTree hg)
  have hnd : (d.map (·.id)).Nodup := driveTree_ids d ▸ hwf.nodup
  rcases mem_levelParents.mp hk with ⟨rfl, rfl⟩ | ⟨f, hf, hfp⟩ <;>
    rcases mem_levelParents.mp hj with ⟨rfl, hr⟩ | ⟨g, hg, hgp⟩
  · rfl
  · exact absurd hg (hroot g hgp.mem)
  · exact absurd (hf.trans hr) (hroot f hfp.mem)
  · have := eq_of_id_eq hnd hfp.mem hgp.mem (hf.trans hg.symm)
    subst this
    exact hfp.depth_unique hwf hgp

/-- Grouping by parent: what was fetched with parent `p`, named in the query
for level `k + 1`, is `p`'s visible children, as long as that level was
fetched. -/
theorem fetched_children {d : Drive} (hwf : WellFormed (driveTree d)) {p k : Nat}
    (hk : p ∈ levelParents d k) (hlt : k < maxCategoryDepth) :
    (fetched d).filter (·.parent == p) = visibleChildren d p := by
  simp only [fetched, List.filter_flatMap, queryLevel, List.filter_filter]
  have hstep : ∀ j ∈ List.range maxCategoryDepth,
      d.filter (fun f => (f.parent == p) && (decide (f.parent ∈ levelParents d j) && !f.ignored)) =
        if j = k then visibleChildren d p else [] := by
    intro j _
    by_cases hjk : j = k
    · subst hjk
      simp only [↓reduceIte, visibleChildren]
      apply List.filter_congr
      intro f _
      by_cases hfp : f.parent = p
      · simp [hfp, hk]
      · simp [beq_false_of_ne hfp]
    · simp only [hjk, ↓reduceIte, List.filter_eq_nil_iff]
      intro f _ hsel
      simp only [Bool.and_eq_true, beq_iff_eq, decide_eq_true_eq] at hsel
      exact hjk (levelParents_unique hwf (hsel.1 ▸ hsel.2.1) hk)
  have hr : List.range maxCategoryDepth = [0, 1, 2] := rfl
  have hk3 : k = 0 ∨ k = 1 ∨ k = 2 := by simp only [maxCategoryDepth] at hlt; omega
  rw [hr, List.flatMap_cons, List.flatMap_cons, List.flatMap_cons, List.flatMap_nil,
    hstep 0 (by simp [hr]), hstep 1 (by simp [hr]), hstep 2 (by simp [hr])]
  rcases hk3 with rfl | rfl | rfl <;> simp

/-! ## The arrangement is the walk -/

theorem flatMap_congr_mem {α β : Type} {l : List α} {f g : α → List β}
    (h : ∀ x ∈ l, f x = g x) : l.flatMap f = l.flatMap g := by
  induction l with
  | nil => rfl
  | cons x xs ih =>
    simp only [List.flatMap_cons]
    rw [h x List.mem_cons_self, ih fun y hy => h y (List.mem_cons_of_mem _ hy)]

theorem arrange_eq {d : Drive} (hwf : WellFormed (driveTree d)) :
    ∀ {m k p : Nat}, p ∈ levelParents d k → k + m = maxCategoryDepth →
      arrange (fetched d) m p = listBelow d m p
  | 0, _, _, _, _ => rfl
  | m + 1, k, p, hk, hkm => by
    simp only [arrange, listBelow]
    rw [fetched_children hwf hk (by omega)]
    apply flatMap_congr_mem
    intro f hf
    have hf' : f.id ∈ levelParents d (k + 1) :=
      List.mem_map.mpr ⟨f, mem_queryLevel.mpr (by
        obtain ⟨hfd, hfp, hfi⟩ := mem_visibleChildren.mp hf
        exact ⟨hfd, hfp ▸ hk, hfi⟩), rfl⟩
    rw [arrange_eq hwf hf' (by omega)]

/-- When Drive's folders form a tree below the category root, fetching them
level by level, grouping by parent and arranging each parent before its subtree
gives exactly the walk `listCategoryTree`: the same folders, in the same order.
So every theorem about `listCategoryTree` holds for the implementation's
procedure. -/
theorem listByLevels_eq {d : Drive} (hwf : WellFormed (driveTree d)) :
    listByLevels d = listCategoryTree d :=
  arrange_eq hwf (k := 0) (by simp [levelParents]) (by simp [maxCategoryDepth])

end CategoryTree
