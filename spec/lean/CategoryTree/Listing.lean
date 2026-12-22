import CategoryTree.Order

/-!
# Listing the tree from Drive

The theorems in `Theorems.lean` and `Order.lean` assume a well-formed tree.
This file shows that `listCategoryTree` produces one, so they hold for every
tree the functions are actually given, and says exactly which folders it lists.

As elsewhere, each statement has a plain-English reading above it.
-/

namespace CategoryTree

/-! ## Which folders are listed -/

theorem mem_visibleChildren {d : Drive} {p : Nat} {f : DriveFolder} :
    f ∈ visibleChildren d p ↔ f ∈ d ∧ f.parent = p ∧ f.ignored = false := by
  simp [visibleChildren]

theorem listBelow_sound {d : Drive} :
    ∀ {n p : Nat} {x : Folder}, x ∈ listBelow d n p →
      ∃ f, f.toFolder = x ∧ ∃ k, k ≤ n ∧ VisiblePath d p f k
  | 0, _, _, h => by simp [listBelow] at h
  | n + 1, p, x, h => by
    simp only [listBelow, List.mem_flatMap] at h
    obtain ⟨c, hc, hx⟩ := h
    obtain ⟨hcd, hcp, hci⟩ := mem_visibleChildren.mp hc
    rcases List.mem_cons.mp hx with hx | hx
    · exact ⟨c, hx.symm, 1, by omega, .child hcd hci hcp⟩
    · obtain ⟨f, hf, k, hk, hp⟩ := listBelow_sound hx
      exact ⟨f, hf, k + 1, by omega, .down hcd hci hcp hp⟩

theorem listBelow_complete {d : Drive} {p : Nat} {f : DriveFolder} {k : Nat}
    (h : VisiblePath d p f k) : ∀ {n}, k ≤ n → f.toFolder ∈ listBelow d n p := by
  induction h with
  | child hf hi hp =>
    intro n hn
    cases n with
    | zero => omega
    | succ n =>
      exact List.mem_flatMap.mpr ⟨_, mem_visibleChildren.mpr ⟨hf, hp, hi⟩, List.mem_cons_self⟩
  | down hg hi hp _ ih =>
    intro n hn
    cases n with
    | zero => omega
    | succ n =>
      exact List.mem_flatMap.mpr ⟨_, mem_visibleChildren.mpr ⟨hg, hp, hi⟩,
        List.mem_cons_of_mem _ (ih (by omega))⟩

/-- A folder is listed exactly when Drive has it at most three levels below the
category root, and no folder on the way down, itself included, has a name
starting with `_`. -/
theorem mem_listCategoryTree {d : Drive} {x : Folder} :
    x ∈ listCategoryTree d ↔
      ∃ f, f.toFolder = x ∧ ∃ k, k ≤ maxCategoryDepth ∧ VisiblePath d root f k :=
  ⟨listBelow_sound, fun ⟨_, hf, _, hk, hp⟩ => hf ▸ listBelow_complete hp hk⟩

/-! ## Facts about `AtOrBelow` in a well-formed tree -/

theorem AtOrBelow.cases_id {t : Tree} {b y : Nat} (h : AtOrBelow t b y) :
    y = b ∨ ∃ f ∈ t, f.id = y ∧ AtOrBelow t b f.parent := by
  cases h with
  | self => exact Or.inl rfl
  | child hf h => exact Or.inr ⟨_, hf, rfl, h⟩

theorem AtOrBelow.trans {t : Tree} {a b c : Nat} (h1 : AtOrBelow t a b)
    (h2 : AtOrBelow t b c) : AtOrBelow t a c := by
  induction h2 with
  | self => exact h1
  | child hf _ ih => exact .child hf ih

/-- Nothing in a tree hangs below a folder that is not in it yet. -/
theorem AtOrBelow.from_fresh {t : Tree} {x y : Nat} (hwf : WellFormed t)
    (hx : x ∉ ids t) (hroot : x ≠ root) (h : AtOrBelow t x y) : y = x := by
  induction h with
  | self => rfl
  | child hf _ ih =>
    rcases hwf.parent_ok hf with hp | hp
    · exact absurd (ih ▸ hp) hroot
    · exact absurd (ih ▸ hp) hx

theorem AtOrBelow.antisymm {t : Tree} (hwf : WellFormed t) {a b : Nat}
    (h1 : AtOrBelow t a b) (h2 : AtOrBelow t b a) : a = b := by
  induction hwf with
  | empty =>
    cases h1 with
    | self => rfl
    | child hf => simp at hf
  | @add t g hwf hid hfresh hpar ih =>
    rcases AtOrBelow.of_append hwf hid hfresh hpar h1 with h1 | ⟨hb, _⟩ <;>
      rcases AtOrBelow.of_append hwf hid hfresh hpar h2 with h2 | ⟨ha, _⟩
    · exact ih h1 h2
    · exact (ha ▸ h1).from_fresh hwf hfresh hid ▸ ha
    · exact ((hb ▸ h2).from_fresh hwf hfresh hid ▸ hb).symm
    · exact ha.trans hb.symm

theorem AtOrBelow.comparable {t : Tree} (hwf : WellFormed t) {a b x : Nat}
    (h1 : AtOrBelow t a x) (h2 : AtOrBelow t b x) :
    AtOrBelow t a b ∨ AtOrBelow t b a := by
  induction h1 with
  | self => exact Or.inr h2
  | @child f hf h ih =>
    rcases h2.cases_id with hb | ⟨f', hf', he, h2⟩
    · exact Or.inl (hb ▸ .child hf h)
    · rw [hwf.unique_ids hf' hf he] at h2
      exact ih h2

theorem WellFormed.parent_ne_id {t : Tree} (h : WellFormed t) :
    ∀ {f}, f ∈ t → f.parent ≠ f.id := by
  induction h with
  | empty => simp
  | add _ hid hfresh hpar ih =>
    intro f hf
    rcases List.mem_append.mp hf with hf | hf
    · exact ih hf
    · rw [List.mem_singleton.mp hf]; exact parent_ne_self hid hfresh hpar

theorem WellFormed.nodup {t : Tree} (h : WellFormed t) : (ids t).Nodup := by
  induction h with
  | empty => simp [ids]
  | add _ _ hfresh _ ih =>
    unfold ids at *
    rw [List.map_append, List.nodup_append]
    exact ⟨ih, by simp, fun a ha b hb => by simp at hb; subst hb; intro he; exact hfresh (he ▸ ha)⟩

/-- `Below t a y`: folder `y` lies strictly below `a`. -/
def Below (t : Tree) (a y : Nat) : Prop := ∃ f ∈ t, f.id = y ∧ AtOrBelow t a f.parent

theorem not_below_self {t : Tree} (hwf : WellFormed t) {c : Folder} (hc : c ∈ t) :
    ¬ Below t c.id c.id := by
  intro ⟨f, hf, he, h⟩
  rw [hwf.unique_ids hf hc he] at h
  exact hwf.parent_ne_id hc (h.antisymm hwf (.child hc .self)).symm

/-- Two folders under the same parent: neither lies below the other, and no
folder lies below both. -/
theorem siblings_apart {t : Tree} (hwf : WellFormed t) {c c' : Folder} (hc : c ∈ t)
    (hc' : c' ∈ t) (hp : c.parent = c'.parent) (hne : c.id ≠ c'.id) :
    ¬ Below t c'.id c.id ∧ ∀ y, Below t c.id y → ¬ Below t c'.id y := by
  have up : ∀ {a b : Folder}, a ∈ t → b ∈ t → a.parent = b.parent →
      AtOrBelow t a.id b.id → a.id = b.id := by
    intro a b ha hb hab h
    rcases h.cases_id with he | ⟨g, hg, he, h⟩
    · exact he.symm
    · rw [hwf.unique_ids hg hb he, ← hab] at h
      exact absurd ⟨a, ha, rfl, h⟩ (not_below_self hwf ha)
  refine ⟨fun ⟨f, hf, he, h⟩ => ?_, fun y ⟨f, hf, he, h⟩ ⟨f', hf', he', h'⟩ => ?_⟩
  · rw [hwf.unique_ids hf hc he, hp] at h
    exact not_below_self hwf hc' ⟨c', hc', rfl, h⟩
  · rw [hwf.unique_ids hf' hf (he'.trans he.symm)] at h'
    rcases h.comparable hwf h' with h | h
    · exact hne (up hc hc' hp h)
    · exact hne (up hc' hc hp.symm h).symm

/-! ## The listing is a well-formed tree -/

/-- `ValidAfter seen t`: `t` is well-formed when the IDs in `seen` are already
there. The listing is built front to back, which this follows. -/
def ValidAfter : List Nat → Tree → Prop
  | _, [] => True
  | seen, f :: rest =>
    f.id ≠ root ∧ f.id ∉ seen ∧ (f.parent = root ∨ f.parent ∈ seen) ∧
      ValidAfter (f.id :: seen) rest

theorem ValidAfter.congr : ∀ {t : Tree} {s s' : List Nat}, (∀ y, y ∈ s ↔ y ∈ s') →
    ValidAfter s t → ValidAfter s' t
  | [], _, _, _, _ => trivial
  | _ :: _, _, _, hs, ⟨hid, hfresh, hpar, hrest⟩ =>
    ⟨hid, fun h => hfresh ((hs _).mpr h), hpar.imp id (hs _).mp,
      hrest.congr fun y => by simp [hs y]⟩

theorem ValidAfter.append : ∀ {a b : Tree} {s : List Nat}, ValidAfter s a →
    ValidAfter (ids a ++ s) b → ValidAfter s (a ++ b)
  | [], _, _, _, hb => by simpa [ids] using hb
  | _ :: _, _, _, ⟨hid, hfresh, hpar, ha⟩, hb =>
    ⟨hid, hfresh, hpar, ha.append (hb.congr fun y => by simp [ids, or_left_comm])⟩

theorem ValidAfter.wellFormed_append : ∀ {r s : Tree}, WellFormed s →
    ValidAfter (ids s) r → WellFormed (s ++ r)
  | [], _, hs, _ => by simpa using hs
  | f :: rest, s, hs, ⟨hid, hfresh, hpar, hrest⟩ => by
    have h := ValidAfter.wellFormed_append (r := rest) (.add hs hid hfresh hpar)
      (hrest.congr fun y => by simp [ids, or_comm])
    simpa using h

theorem ValidAfter.wellFormed {t : Tree} (h : ValidAfter [] t) : WellFormed t := by
  simpa using ValidAfter.wellFormed_append WellFormed.empty (by simpa [ids] using h)

theorem mem_driveTree {d : Drive} {f : DriveFolder} (h : f ∈ d) : f.toFolder ∈ driveTree d :=
  List.mem_map_of_mem h

@[simp] theorem DriveFolder.toFolder_id (f : DriveFolder) : f.toFolder.id = f.id := rfl
@[simp] theorem DriveFolder.toFolder_parent (f : DriveFolder) : f.toFolder.parent = f.parent := rfl

theorem VisiblePath.mem {d : Drive} {p : Nat} {f : DriveFolder} {k : Nat}
    (h : VisiblePath d p f k) : f ∈ d := by
  induction h with
  | child hf => exact hf
  | down _ _ _ _ ih => exact ih

theorem VisiblePath.atOrBelow {d : Drive} {p : Nat} {f : DriveFolder} {k : Nat}
    (h : VisiblePath d p f k) : AtOrBelow (driveTree d) p f.parent := by
  induction h with
  | child _ _ hp => exact hp ▸ .self
  | @down p g _ _ hg _ hp _ ih =>
    have hgb : AtOrBelow (driveTree d) p g.id := by
      have := AtOrBelow.child (t := driveTree d) (x := p) (mem_driveTree hg)
        (by simpa [hp] using AtOrBelow.self)
      simpa using this
    exact hgb.trans ih

theorem listBelow_below {d : Drive} {n p : Nat} {x : Folder} (h : x ∈ listBelow d n p) :
    Below (driveTree d) p x.id := by
  obtain ⟨f, hf, _, _, hp⟩ := listBelow_sound h
  subst hf
  exact ⟨f.toFolder, mem_driveTree hp.mem, rfl, by simpa using hp.atOrBelow⟩

theorem listBelow_valid {d : Drive} (hwf : WellFormed (driveTree d)) :
    ∀ (n p : Nat) (seen : List Nat), (p = root ∨ p ∈ seen) →
      (∀ y ∈ seen, ¬ Below (driveTree d) p y) → ValidAfter seen (listBelow d n p)
  | 0, _, _, _, _ => trivial
  | n + 1, p, seen, hp, hseen => by
    have ihn := listBelow_valid hwf n
    -- The children of `p` one block at a time; `seen` grows with each block.
    suffices h : ∀ (cs : Drive) (seen : List Nat), (∀ c ∈ cs, c ∈ d ∧ c.parent = p) →
        (cs.map (·.id)).Nodup → (p = root ∨ p ∈ seen) →
        (∀ y ∈ seen, ∀ c ∈ cs, y ≠ c.id ∧ ¬ Below (driveTree d) c.id y) →
        ValidAfter seen (cs.flatMap fun c => c.toFolder :: listBelow d n c.id) by
      refine h _ seen (fun c hc => ?_) ?_ hp (fun y hy c hc => ?_)
      · obtain ⟨hcd, hcp, _⟩ := mem_visibleChildren.mp hc; exact ⟨hcd, hcp⟩
      · refine (List.Sublist.map _ List.filter_sublist).nodup ?_
        have := hwf.nodup
        simpa [ids, driveTree, Function.comp_def] using this
      · obtain ⟨hcd, hcp, _⟩ := mem_visibleChildren.mp hc
        have hcp' : AtOrBelow (driveTree d) p c.toFolder.parent := by simpa [hcp] using AtOrBelow.self
        have hcb : Below (driveTree d) p c.id := ⟨c.toFolder, mem_driveTree hcd, rfl, hcp'⟩
        refine ⟨fun he => hseen y hy (he ▸ hcb), fun ⟨f, hf, he, h⟩ => hseen y hy ?_⟩
        have hca : AtOrBelow (driveTree d) p c.id := by
          simpa using AtOrBelow.child (mem_driveTree hcd) hcp'
        exact ⟨f, hf, he, hca.trans h⟩
    intro cs
    induction cs with
    | nil => intro _ _ _ _ _; trivial
    | cons c cs ih =>
      intro seen hcs hnd hp hseen
      have ⟨hcd, hcp⟩ := hcs c List.mem_cons_self
      have hct := mem_driveTree hcd
      rw [List.flatMap_cons]
      refine ValidAfter.append ⟨hwf.id_ne_root hct, fun h => (hseen _ h c List.mem_cons_self).1 rfl,
        by rw [DriveFolder.toFolder_parent, hcp]; exact hp, ihn c.id (c.id :: seen) (Or.inr List.mem_cons_self) ?_⟩ ?_
      · intro y hy
        rcases List.mem_cons.mp hy with hy | hy
        · rw [hy]; simpa using not_below_self hwf hct
        · exact (hseen y hy c List.mem_cons_self).2
      · simp only [List.map_cons, List.nodup_cons] at hnd
        refine ih _ (fun c' hc' => hcs c' (List.mem_cons_of_mem _ hc')) hnd.2
          (hp.imp id fun h => List.mem_append_right _ h) (fun y hy c' hc' => ?_)
        have ⟨hc'd, hc'p⟩ := hcs c' (List.mem_cons_of_mem _ hc')
        have hne : c.id ≠ c'.id := fun he => hnd.1 (he ▸ List.mem_map_of_mem hc')
        have apart := siblings_apart hwf hct (mem_driveTree hc'd) (hcp.trans hc'p.symm) hne
        have apart' := siblings_apart hwf (mem_driveTree hc'd) hct (hc'p.trans hcp.symm) hne.symm
        simp only [DriveFolder.toFolder_id] at apart apart'
        rcases List.mem_append.mp hy with hy | hy
        · simp only [ids, List.map_cons, List.mem_cons] at hy
          rcases hy with hy | hy
          · simp only [DriveFolder.toFolder_id] at hy
            exact ⟨hy ▸ hne, hy ▸ apart.1⟩
          · obtain ⟨x, hx, rfl⟩ := List.mem_map.mp hy
            have hb := listBelow_below hx
            exact ⟨fun he => apart'.1 (he ▸ hb), apart.2 _ hb⟩
        · exact hseen y hy c' (List.mem_cons_of_mem _ hc')

/-- When Drive's folders form a tree below the category root (every folder has
one parent and there are no cycles, as on a shared drive), the listing is a
well-formed tree. So every theorem about well-formed trees holds for the trees
the classifier and the sweeper actually work with. -/
theorem listCategoryTree_wellFormed {d : Drive} (hwf : WellFormed (driveTree d)) :
    WellFormed (listCategoryTree d) :=
  ValidAfter.wellFormed (listBelow_valid hwf _ root [] (Or.inl rfl) (by simp))

end CategoryTree
