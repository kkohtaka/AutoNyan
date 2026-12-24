# Architecture decision records

This directory holds the project's architecture decision records (ADRs): short
documents that record a decision, the options that were on the table, and why
one was chosen. They sit next to the Docusaurus site but are not part of it —
the site only builds `docs/docs/`.

## When to write one

Write an ADR when a decision changes how the project is built, reviewed,
released, or operated, and the reason would otherwise be scattered across
issues and pull requests. Code-level rationale still belongs in `CLAUDE.md` or
a code comment (see its Comment Policy); an ADR records the decision and points
there when the two meet.

## Format

- File name: `NNNN-short-title.md`, numbered in order, never reused.
- Sections: **Status**, **Context**, **Decision**, **Consequences**.
- Status is one of `Proposed`, `Accepted`, `Superseded by NNNN`, or
  `Rejected`. Merging the pull request that adds an ADR accepts it.
- An accepted ADR is not rewritten. To change a decision, add a new ADR and
  mark the old one superseded.
- The Private Data Policy in `CLAUDE.md` applies: no Drive names or IDs,
  document content, project IDs, or other private environment values.

## Index

- [0001 — Move daily triage from a cloud Routine to Orca](0001-move-daily-triage-to-orca.md)
- [0002 — Lean specification pilot: review and next step](0002-lean-pilot-review.md) (Proposed)
