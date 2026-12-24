#!/bin/bash
# Check the Lean proofs, regenerate the table, and stamp both with digests so
# that Jest can tell a stale or hand-edited table without Lean installed
# (spec/lean/README.md).
set -euo pipefail

cd "$(dirname "$0")/../spec"

(cd lean && lake build --wfail)
(cd lean && lake exe vectors) >vectors/category-tree.json

{
	find lean -path lean/.lake -prune -o -type f \
		\( -name '*.lean' -o -name lean-toolchain -o -name lakefile.toml \) -print |
		LC_ALL=C sort | xargs sha256sum
	sha256sum vectors/category-tree.json
} >vectors/category-tree.sources
