import CategoryTree.Model

/-!
# Test-vector generator

Builds small trees, evaluates the model on them, and renders the results as
JSON for the Jest suite in `src/shared`. Every tree is checked to be
well-formed first, so each vector lies inside the theorems' hypotheses.
-/

namespace CategoryTree.Vectors

/-- Executable check of `WellFormed`. -/
def isWellFormed (t : Tree) : Bool :=
  go [] t
where
  go (seen : List Nat) : Tree → Bool
    | [] => true
    | f :: rest =>
      f.id != root && !seen.contains f.id &&
        (f.parent == root || seen.contains f.parent) && go (f.id :: seen) rest

/-! ## Trees -/

/-- Every way to hang `n` folders numbered `1..n` below the root in tree order:
folder `k` picks its parent among the root and folders `1..k-1`. -/
def shapes : Nat → List (List Nat)
  | 0 => [[]]
  | n + 1 => (shapes n).flatMap fun ps => (List.range (n + 1)).map fun p => ps ++ [p]

def build (parents : List Nat) (descs : List (Option String)) : Tree :=
  (parents.zip descs).zipIdx.map fun ((p, d), i) => { id := i + 1, parent := p, description := d }

/-- Every assignment of the palette to `n` folders. -/
def assignments (palette : Nat → List (Option String)) : Nat → List (List (Option String))
  | 0 => [[]]
  | n + 1 => (assignments palette n).flatMap fun ds => (palette (n + 1)).map fun d => ds ++ [d]

def palette3 (k : Nat) : List (Option String) :=
  [none, some " \t ", some s!"  rule-{k}  "]

def palette5 (k : Nat) : List (Option String) :=
  [none, some "", some s!" rule-{k} ", some " \n ", some s!"rule-{k}"]

def palette2 (k : Nat) : List (Option String) :=
  [none, some s!"rule-{k}"]

/-- All shapes up to three folders with every description from `palette3`. -/
def smallTrees : List Tree :=
  (List.range 4).flatMap fun n =>
    (shapes n).flatMap fun ps => (assignments palette3 n).map (build ps)

/-- Four-folder shapes with a few rotating description patterns. -/
def wideTrees : List Tree :=
  (shapes 4).flatMap fun ps =>
    (List.range 4).map fun r =>
      build ps ((List.range 4).map fun k => (palette5 (k + 1))[(k + r) % 5]!)

def longRule : String := " " ++ String.ofList (List.replicate 600 'a')

/-- A rule whose 500-character cap lands right after a space. -/
def capBoundaryRule : String :=
  String.ofList (List.replicate 499 'x') ++ " " ++ String.ofList (List.replicate 100 'y')

/-- IDs out of numeric order, several roots, the description cap. -/
def handTrees : List Tree :=
  [ [ ⟨5, 0, none⟩, ⟨2, 5, some longRule⟩, ⟨9, 2, none⟩, ⟨1, 0, some " "⟩, ⟨7, 1, none⟩,
      ⟨3, 7, some "leaf"⟩ ],
    [ ⟨4, 0, some capBoundaryRule⟩, ⟨8, 4, none⟩, ⟨6, 8, none⟩, ⟨10, 0, none⟩ ] ]

def queryTrees : List Tree := smallTrees ++ wideTrees ++ handTrees

def absentId : Nat := 99

/-! ## Fingerprint pairs -/

structure Pair where
  change : String
  base : Tree
  variant : Tree
  folder : Nat

def setDescription (t : Tree) (x : Nat) (d : Option String) : Tree :=
  t.map fun f => if f.id = x then { f with description := d } else f

def depth (t : Tree) (f : Folder) : Nat :=
  go t.length f.parent
where
  go : Nat → Nat → Nat
    | 0, _ => 0
    | fuel + 1, p => match t.find? (·.id == p) with
      | some g => go fuel g.parent + 1
      | none => 0

/-- The same folders listed level by level, as a breadth-first listing would. -/
def levelOrder (t : Tree) : Tree :=
  t.mergeSort fun a b => depth t a ≤ depth t b

/-- Level by level, siblings in reverse order. -/
def levelOrderReversed (t : Tree) : Tree :=
  t.reverse.mergeSort fun a b => depth t a ≤ depth t b

/-- Each parent followed by its subtree, as `listCategoryTree` returns it, but
with siblings in reverse order: what renaming folders can do to a listing. -/
def reverseSiblings (t : Tree) : Tree :=
  go t.length root
where
  go : Nat → Nat → Tree
    | 0, _ => []
    | fuel + 1, p => (t.filter (·.parent == p)).reverse.flatMap fun f => f :: go fuel f.id

/-- Other well-formed listings of the same folders, each named by how it was
made, without repeats and without the original listing. -/
def reorderings (t : Tree) : List (String × Tree) :=
  let candidates :=
    [("level-order", levelOrder t), ("level-order-reversed", levelOrderReversed t),
      ("reverse-siblings", reverseSiblings t)]
  candidates.foldl (fun acc (name, v) =>
    if v = t || acc.any (·.2 = v) then acc else acc ++ [(name, v)]) []

def pairsFor (t : Tree) (x : Folder) : List Pair :=
  let child := t.find? (·.parent == x.id)
  [ some ⟨"add-child", t, t ++ [⟨50, x.id, none⟩], x.id⟩,
    child.map fun c => ⟨"add-grandchild", t, t ++ [⟨51, c.id, some "deeper"⟩], x.id⟩,
    some ⟨"add-elsewhere", t, t ++ [⟨52, root, some "other"⟩], x.id⟩,
    some ⟨"describe-folder", t, setDescription t x.id (some "new-rule"), x.id⟩,
    some ⟨"blank-folder", t, setDescription t x.id (some "  "), x.id⟩,
    (if x.parent = root then none
     else some ⟨"describe-parent", t, setDescription t x.parent (some "parent-rule"), x.id⟩)
  ].filterMap id

def pairTrees : List Tree :=
  (List.range 4).flatMap fun n =>
    (shapes n).flatMap fun ps => (assignments palette2 n).map (build ps)

def pairs : List Pair :=
  pairTrees.flatMap fun t => t.flatMap (pairsFor t)

/-! ## JSON rendering -/

def jsonString (s : String) : String :=
  "\"" ++ String.join (s.toList.map fun c =>
    match c with
    | '"' => "\\\""
    | '\\' => "\\\\"
    | '\n' => "\\n"
    | '\t' => "\\t"
    | '\r' => "\\r"
    | c => c.toString) ++ "\""

def jsonOption : Option String → String
  | none => "null"
  | some s => jsonString s

def jsonArray (items : List String) : String :=
  "[" ++ ", ".intercalate items ++ "]"

def folderId (n : Nat) : String :=
  if n = root then "root" else s!"f{n}"

/-- A folder is written as `[id, parentId, description]` to keep the file small. -/
def jsonTree (t : Tree) : String :=
  jsonArray (t.map fun f =>
    jsonArray [jsonString (folderId f.id), jsonString (folderId f.parent), jsonOption f.description])

def jsonResult (t : Tree) (x : Nat) : String :=
  "{" ++ s!"\"folderId\": {jsonString (folderId x)}, " ++
    s!"\"subtree\": {jsonArray ((subtree t x).map fun f => jsonString (folderId f.id))}, " ++
    s!"\"namingRule\": {jsonOption (effectiveRule t x)}" ++ "}"

/-- One tree with the model's answer for each of its folders, the root, and an
ID that is not in the tree. -/
def jsonQueryCase (t : Tree) : String :=
  "{" ++ s!"\"tree\": {jsonTree t}, \"results\": " ++
    jsonArray ((t.map (·.id) ++ [root, absentId]).map (jsonResult t)) ++ "}"

def jsonPair (p : Pair) : String :=
  "{" ++ s!"\"change\": {jsonString p.change}, \"folderId\": {jsonString (folderId p.folder)}, " ++
    s!"\"sameFingerprint\": {decide (fingerprint p.base p.folder = fingerprint p.variant p.folder)}, " ++
    s!"\"variant\": {jsonTree p.variant}" ++ "}"

/-- One base tree with every variant derived from it. -/
def jsonPairCase (t : Tree) : String :=
  "{" ++ s!"\"base\": {jsonTree t}, \"variants\": " ++
    jsonArray ((t.flatMap (pairsFor t)).map jsonPair) ++ "}"

/-- One tree, the model's answers for it, and other listings of the same folders,
for which the answers must be the same (`Order.lean`). -/
def jsonReorderCase (t : Tree) : String :=
  "{" ++ s!"\"base\": {jsonTree t}, \"results\": " ++
    jsonArray ((t.map (·.id) ++ [root, absentId]).map (jsonResult t)) ++ ", \"variants\": " ++
    jsonArray ((reorderings t).map fun (name, v) =>
      "{" ++ s!"\"change\": {jsonString name}, \"tree\": {jsonTree v}" ++ "}") ++ "}"

/-- Every shape up to four folders, rules on alternate folders, plus the
hand-written trees. Order bugs depend on the shape, hardly on descriptions. -/
def reorderTrees : List Tree :=
  let shaped := (List.range 5).flatMap fun n =>
    (shapes n).map fun ps =>
      build ps ((List.range n).map fun k => if k % 2 = 0 then some s!"rule-{k + 1}" else none)
  (shaped ++ handTrees).filter fun t => !(reorderings t).isEmpty

/-- Every list of up to three IDs drawn from three folders, repeats included. -/
def folderIdLists : List (List Nat) :=
  (List.range 4).flatMap fun n =>
    (List.range n).foldl (fun acc _ => acc.flatMap fun l => [1, 2, 3].map (l ++ [·])) [[]]

def jsonFolderSetCase (a : List Nat) : String :=
  "{" ++ s!"\"ids\": {jsonArray (a.map (jsonString ∘ folderId))}, \"comparisons\": " ++
    jsonArray (folderIdLists.map fun b =>
      "{" ++ s!"\"ids\": {jsonArray (b.map (jsonString ∘ folderId))}, " ++
        s!"\"sameHash\": {decide (folderSetKey a = folderSetKey b)}" ++ "}") ++ "}"

def jsonLines (items : List String) : String :=
  "[\n" ++ ",\n".intercalate (items.map ("    " ++ ·)) ++ "\n  ]"

def render : Except String String := do
  for t in queryTrees ++ pairs.flatMap (fun p => [p.base, p.variant]) ++
      reorderTrees.flatMap (fun t => (reorderings t).map (·.2)) do
    unless isWellFormed t do
      throw s!"generated tree is not well-formed: {repr t}"
  -- A reordering must be a reordering, or the case asserts nothing.
  for t in reorderTrees do
    for (name, v) in reorderings t do
      unless v.length = t.length && t.all (v.contains ·) do
        throw s!"{name} is not a reordering of {repr t}"
  return "{\n" ++
    "  \"_comment\": \"Generated by spec/lean (lake exe vectors). Do not edit by hand.\",\n" ++
    s!"  \"queries\": {jsonLines (queryTrees.map jsonQueryCase)},\n" ++
    s!"  \"fingerprintPairs\": {jsonLines ((pairTrees.filter (!·.isEmpty)).map jsonPairCase)},\n" ++
    s!"  \"reorderings\": {jsonLines (reorderTrees.map jsonReorderCase)},\n" ++
    s!"  \"folderSets\": {jsonLines (folderIdLists.map jsonFolderSetCase)}\n" ++
    "}\n"

end CategoryTree.Vectors
