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

end CategoryTree
