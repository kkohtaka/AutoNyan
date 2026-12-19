# 0001 — Move daily triage from a cloud Routine to Orca

- **Status:** Accepted
- **Date:** 2026-12-19

## Context

Daily triage (`.claude/skills/daily-triage/`) runs today as a scheduled Claude
Code cloud session (a "Routine"). It reads open issues and pull requests,
implements the issues that need no decision behind draft pull requests, follows
CI, replies to review threads, and sends a Slack digest. It authenticates to
GitHub as the repository owner and talks to GitHub through the GitHub MCP
server, because a cloud session has no `gh`.

The owner's other repositories already run the same kind of loop as Orca
workers on a self-hosted workstation, pushing as the `kkohtaka-ccbot` GitHub
App. Moving AutoNyan onto the same loop gives one way of working across
repositories, but it changes several things this repository's CI and review
setup take for granted:

- **Who pushes.** Worker pull requests are authored by `kkohtaka-ccbot[bot]`,
  not the owner. The Test workflow dispatches the staging Terraform plan only
  for the owner's and Renovate's pull requests, so a ccbot pull request never
  gets the required `terraform/plan/staging` status and can never merge.
  Auto Approve uses the same author list.
- **Workflow files.** The ccbot App has no `workflows` permission, so it cannot
  push changes under `.github/workflows/`. Any such change has to be proposed
  in the pull request body and committed by the owner.
- **The skill itself.** `daily-triage` is written as cloud-session-only: MCP
  tools instead of `gh`, and no permission to run `gh`. It needs a rewrite for
  a `gh`-based host (the decision rules mostly carry over).
- **Review is thin.** The `master` ruleset requires one approval, but Auto
  Approve grants it automatically, and Copilot review is the only reader. In
  practice the human gate is "the owner takes the pull request out of draft".
- **The queue is small.** Most days the Routine finds nothing to do, so one
  round a day is enough.

## Decision

The migration goes ahead in stages: prerequisites first (with the Routine still
running), then an Orca round replaces the Routine, then the development flow is
aligned with the other repositories, then a small Lean pilot. The owner decided
the following twelve points.

1. **ccbot pull requests get the Terraform plan automatically.**
   `kkohtaka-ccbot[bot]` is added to the author condition of the
   `trigger-terraform-plan` job in `test.yml`. The plan runs pull-request code
   with staging plan credentials, but the Routine already does the same thing
   under the owner's name, so the exposure does not grow. The alternative — the
   owner commenting `/terraform plan` on every pull request — would block the
   required check every time and defeat the point of an automated round.

2. **Approvals: by hand now, zero later.** For now the owner approves ccbot pull
   requests by hand; ccbot is *not* added to Auto Approve. Once the AI review's
   `Review result` status is a required check, the required approval count goes
   to 0 and Auto Approve and Copilot review are removed. Adding ccbot to Auto
   Approve would mean "a machine writes it and a machine approves it", which is
   weaker than today. Manual approval is cheap while the volume is low.

3. **No auto-merge from workers until `Review result` is required.** After that,
   workers may enable auto-merge only on pull requests that touch none of
   `terraform/`, `.github/`, IAM, or billing. A merge to `master` deploys to
   staging automatically, so infrastructure and CI changes keep an owner gate;
   production still needs a version tag and an approver, which keeps the risk
   of the rest small.

4. **The Slack digest stays a daily DM to the owner.** The job of showing
   pending decisions every day is worth keeping. If the Slack connector turns
   out not to work from an Orca round, the digest moves to wherever the other
   repositories' round reports go.

5. **AutoNyan gets its own Orca round, once a day.** The queue is nearly empty
   and the skills and rules differ from the other repositories, so joining their
   three-times-a-day round would cost more than it returns. Revisit if activity
   grows.

6. **Renovate stays, but major updates of runtime dependencies lose
   automerge.** Renovate carries custom rules for Terraform, tflint, and the
   devcontainer that would have to be rebuilt to switch to Dependabot. Today
   every update, majors included, merges itself once checks are green, which
   contradicts the idea that the weekly Renovate triage waits for approval.
   Runtime majors will wait for the owner in that triage.

7. **Copilot review is removed once `Review result` is required.** Two sources
   of review findings double the thread cleanup for the same coverage.

8. **The cloud-session path stays for interactive use; daily triage becomes
   `gh`-only.** Using the repository from a cloud session is still useful, and
   removing that path later is easy. The scheduled triage, however, will only
   run on the `gh` route, which removes its MCP workarounds.

9. **No Google Cloud credentials on the worker host.** Logs and Firestore data
   contain the content of the owner's private documents. Keeping keys out of
   agent environments is the existing rule; deployed-function logs are read
   through the Cloud Logging connector when it is available, and are otherwise
   an owner task.

10. **A Lean pilot, kept small.** The first target is the category folder tree:
    the pure functions that select a folder subtree, resolve the effective
    naming rule, and compute the folder-organization fingerprint. They are about
    200 lines, call no external service, must agree across three separately
    deployed functions, and have already produced bugs. The approach is a Lean
    model with proofs, plus test vectors generated from the model that Jest
    checks the TypeScript implementation against; Mathlib is not used. The
    pilot runs for 4 weeks or 6 worker runs, whichever comes first, and ends
    with a review against written success and stop criteria. If it stops, the
    prose spec and property-based tests remain.

11. **The owner reads the Lean theorem statements.** The proofs can be left to
    the tooling, but someone has to confirm that what was proved is the
    behavior the owner wants. Each theorem carries a one- or two-line prose
    explanation to make that practical.

12. **No release workflow or release deploy key for now; add `v*` tag rulesets.**
    A `v*` tag push deploys to production, so protecting tags (no moving, only
    admins delete, restricted creation) matters more than automating their
    creation. The `production` environment already requires an approver.

## Consequences

- Until the owner commits the `test.yml` change from decision 1, every ccbot
  pull request is blocked on `terraform/plan/staging`. Every later change under
  `.github/workflows/` — including the CI matrix edits the `add-function` skill
  makes — likewise needs an owner commit.
- ccbot pull requests need a manual owner approval until decision 2's second
  step lands.
- Machine-written and owner-written changes become distinguishable on GitHub,
  which the Routine (pushing as the owner) did not allow.
- Later pull requests carry the rest of the plan: the `gh`-based `daily-triage`
  rewrite, a `REVIEW.md` and the AI review workflow, the Renovate rule change,
  the spec and ADR conventions, and the Lean pilot ADR. The Routine is paused,
  not deleted, on the day the Orca round takes over, and deleted only after
  seven consecutive successful rounds; the two never run in parallel, so the
  digest and the comments have one author.
