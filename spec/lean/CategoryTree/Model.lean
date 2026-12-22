/-!
# Model of the category-folder tree

The TypeScript side keeps the tree as a flat list of folders in tree order,
each folder naming its parent (`CategoryFolder[]` in `src/shared`). The model
keeps the same shape so that a generated test case maps one to one onto the
implementation's input. Folder IDs are numbers here and strings there; the
vector generator does the renaming.
-/

namespace CategoryTree

/-- The category root. It is the parent of every top-level category but is not
a folder of the tree itself. -/
def root : Nat := 0

structure Folder where
  id : Nat
  parent : Nat
  description : Option String
  deriving Repr, DecidableEq, Inhabited

abbrev Tree := List Folder

def ids (t : Tree) : List Nat := t.map (·.id)

/-- The trees the implementation is ever given: built by adding folders one at
a time, each with a fresh ID, whose parent is the root or a folder already
added. This is what the level-by-level Drive listing produces. -/
inductive WellFormed : Tree → Prop
  | empty : WellFormed []
  | add {t : Tree} {f : Folder} :
      WellFormed t → f.id ≠ root → f.id ∉ ids t →
      (f.parent = root ∨ f.parent ∈ ids t) → WellFormed (t ++ [f])

/-- `AtOrBelow t x y`: folder `y` is `x` itself, or a folder somewhere under
`x`. -/
inductive AtOrBelow (t : Tree) (x : Nat) : Nat → Prop
  | self : AtOrBelow t x x
  | child {f : Folder} : f ∈ t → AtOrBelow t x f.parent → AtOrBelow t x f.id

/-! ## Selecting a subtree (`listCategorySubtree`) -/

def subtreeStep (x : Nat) (acc : Tree) (f : Folder) : Tree :=
  if f.id = x ∨ f.parent ∈ ids acc then acc ++ [f] else acc

/-- One pass over the tree, keeping a folder when it is `x` or its parent was
already kept. -/
def subtree (t : Tree) (x : Nat) : Tree :=
  t.foldl (subtreeStep x) []

/-! ## The effective naming rule (`resolveNamingRule`) -/

/-- The cap the implementation puts on a folder description. -/
def maxDescriptionLength : Nat := 500

def trimWhitespace (s : List Char) : List Char :=
  ((s.dropWhile Char.isWhitespace).reverse.dropWhile Char.isWhitespace).reverse

/-- A description counts as a rule once trimmed and capped, unless nothing is
left. -/
def normalizeDescription : Option String → Option String
  | none => none
  | some d =>
    let s := trimWhitespace d.toList
    if s.isEmpty then none
    else some (String.ofList (trimWhitespace (s.take maxDescriptionLength)))

def ownRule (f : Folder) : Option String := normalizeDescription f.description

/-- `RuleOf t x r` says, directly in terms of the tree, that the naming rule of
`x` is `r`: `x` has a usable description `r` of its own, or it has none and
inherits its parent's rule. A folder not in the tree (the root included) has
no rule. Nothing here depends on the order the tree lists its folders in. -/
inductive RuleOf (t : Tree) : Nat → Option String → Prop
  | notInTree {x : Nat} : x ∉ ids t → RuleOf t x none
  | own {x : Nat} {f : Folder} {r : String} :
      f ∈ t → f.id = x → ownRule f = some r → RuleOf t x (some r)
  | inherit {x : Nat} {f : Folder} {r : Option String} :
      f ∈ t → f.id = x → ownRule f = none → RuleOf t f.parent r → RuleOf t x r

def ruleStep (acc : Nat → Option String) (f : Folder) : Nat → Option String :=
  fun k => if k = f.id then (ownRule f).or (acc f.parent) else acc k

/-- The rule of every folder, computed in tree order so that a parent's rule is
known before its children are reached. -/
def effectiveRule (t : Tree) (x : Nat) : Option String :=
  t.foldl ruleStep (fun _ => none) x

/-! ## The folder-organization fingerprint (`folderOrganizationFingerprint`)

The implementation hashes its fingerprint. The model keeps the hash input
instead: two fingerprints are equal exactly when these values are equal, as
long as the hash has no collisions. -/

def childIds (t : Tree) (x : Nat) : List Nat :=
  (t.filter (·.parent = x)).map (·.id)

structure Fingerprint where
  rule : Option String
  children : List Nat
  deriving Repr, DecidableEq

def fingerprint (t : Tree) (x : Nat) : Fingerprint :=
  { rule := effectiveRule t x, children := (childIds t x).mergeSort }

/-! ## The category-folder set fingerprint (`categoryFolderSetHash`)

As with the folder fingerprint, the model keeps the hash input: the IDs in
sorted order. The implementation joins them with commas before hashing, which
loses nothing as long as no ID is empty or contains a comma; Drive IDs never
do. -/

def folderSetKey (folderIds : List Nat) : List Nat :=
  folderIds.mergeSort

/-! ## Re-evaluation after the tree changes (the sweeper and the classifier)

When the classifier files a document in folder `y`, it stores the fingerprint
of `y` and the naming rule the document's name was made under (as hashes; the
model keeps the hash inputs, as above). A later sweep compares the stored
fingerprint with the folder's current one. -/

/-- What a sweep does with a document filed in a category folder. -/
inductive SweepAction
  /-- Nothing changed for its folder; the document is left alone. -/
  | upToDate
  /-- Filed before fingerprints were recorded, in a folder with nowhere to move
  to: the current fingerprint and rule are recorded, nothing else happens. -/
  | adopt
  /-- Sent back to the classifier. -/
  | reevaluate
  deriving Repr, DecidableEq

/-- The sweep's decision for a document in folder `x` of the current tree `t`,
given the fingerprint stored with it (`none` when it was filed before
fingerprints were recorded). -/
def sweepAction (t : Tree) (x : Nat) (stored : Option Fingerprint) : SweepAction :=
  match stored with
  | some s => if s = fingerprint t x then .upToDate else .reevaluate
  | none => if childIds t x = [] then .adopt else .reevaluate

/-- Whether the classifier renames a re-evaluated document it files in `dest`:
exactly when the rule there differs from the one its name was made under. A
document filed before fingerprints were recorded comes without a rule
(`none`) and is never renamed. -/
def renameDue (storedRule : Option (Option String)) (t : Tree) (dest : Nat) : Bool :=
  match storedRule with
  | some r => decide (r ≠ effectiveRule t dest)
  | none => false

/-- Whether the sweep of the Uncategorized folder sends a document back to the
classifier, given the set fingerprint stored when it was last classified. -/
def uncategorizedDue (stored : Option (List Nat)) (t : Tree) : Bool :=
  decide (stored ≠ some (folderSetKey (ids t)))

/-! ## Listing the tree from Drive (`listCategoryTree`)

Drive is modeled as the list of folders below the category root, each naming
its parent. Within one parent, the list order is the order Drive answers in
(by name); across parents it does not matter, since the listing groups folders
by parent. -/

structure DriveFolder where
  id : Nat
  parent : Nat
  name : String
  description : Option String
  deriving Repr, DecidableEq, Inhabited

abbrev Drive := List DriveFolder

/-- A folder whose name starts with `_` is the user's own; it is skipped
together with everything below it. -/
def DriveFolder.ignored (f : DriveFolder) : Bool := f.name.startsWith "_"

/-- Levels of folders below the category root that are listed. -/
def maxCategoryDepth : Nat := 3

/-- Drive leaves out an empty description, so it never reaches the tree. -/
def DriveFolder.toFolder (f : DriveFolder) : Folder :=
  { id := f.id, parent := f.parent,
    description := if f.description = some "" then none else f.description }

def driveTree (d : Drive) : Tree := d.map DriveFolder.toFolder

def visibleChildren (d : Drive) (p : Nat) : Drive :=
  d.filter fun f => f.parent == p && !f.ignored

/-- Each folder followed by everything listed below it, at most `n` levels
down. The implementation fetches the folders level by level to bound the
number of Drive calls, then arranges them in this order. -/
def listBelow (d : Drive) : Nat → Nat → Tree
  | 0, _ => []
  | n + 1, p => (visibleChildren d p).flatMap fun f => f.toFolder :: listBelow d n f.id

def listCategoryTree (d : Drive) : Tree := listBelow d maxCategoryDepth root

/-- `VisiblePath d p f k`: Drive has folder `f` exactly `k` levels below `p`,
and neither `f` nor any folder between `p` and `f` has a name starting with
`_`. -/
inductive VisiblePath (d : Drive) : Nat → DriveFolder → Nat → Prop
  | child {p : Nat} {f : DriveFolder} :
      f ∈ d → f.ignored = false → f.parent = p → VisiblePath d p f 1
  | down {p : Nat} {g f : DriveFolder} {k : Nat} :
      g ∈ d → g.ignored = false → g.parent = p → VisiblePath d g.id f k →
      VisiblePath d p f (k + 1)

end CategoryTree
