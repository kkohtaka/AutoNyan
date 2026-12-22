import CategoryTree

def main : IO UInt32 := do
  match CategoryTree.Vectors.render with
  | .ok json => IO.print json; return 0
  | .error e => IO.eprintln e; return 1
