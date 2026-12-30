# Reviewing a change

For whoever reviews a change to this repository, person or agent. Report what
is wrong or unproven; do not approve. Merging is a person's decision, and a
merge to `master` deploys to staging on its own.

## Look at

- **Private data.** This repository is public. A Drive file or folder name, a
  Drive ID, extracted text or anything else about a document, the project id,
  a bucket name that embeds it, or a value from the gitignored
  `terraform/environments/*.tfvars` is a finding wherever it appears: code, a
  test fixture, a comment, documentation, a commit message, or the pull
  request description. The Private Data Policy in CLAUDE.md lists what counts.
  Quote no such value in a finding; name the file and line.
- **IAM and Terraform.** A project-level binding where a resource-level one
  would do, a role wider than the call needs, token-creator granted anywhere
  but on the Drive identity itself, a function's own service account shared
  on Drive, a new Google Cloud service without the matching CI role, a bucket
  or Firestore resource that a change would replace or destroy, and a
  resource name that does not follow the naming convention in CLAUDE.md.
- **The event pipeline.** A handler that throws on a permanent failure gets
  retried until the event expires; one that swallows a transient failure loses
  the document. Check which errors a change treats as which, that a stage
  stays correct when the same event is delivered twice, and that a permanent
  failure publishes a failure notification (except in the stage that delivers
  them, which only acknowledges it). A misconfigured deployment (a missing or
  unusable environment variable) is transient, never permanent: it throws
  `ConfigurationError` and is retried until a redeploy fixes it, so no event
  is dropped in the meantime. A handler exported without
  `withEventContext`, or wrapped so that it takes more than two parameters,
  never resolves in production.
- **Drive access.** Drive answers a folder the caller cannot see with an
  empty listing, not an error. A change that builds a Drive client without
  `createDriveAuth`, falls back to the runtime account, or moves or trashes
  files with the writer identity is a finding.
- **Test-support code in production paths**, as the Test-Support Code Policy
  in CLAUDE.md defines it: a payload field, metadata or flag that exists only
  so a test can see or steer behaviour.
- **Tests whose assertions changed.** Read these before the code. A test
  changed to agree with new behaviour needs a reason in the pull request. A
  removed or skipped test, or a mock that no longer reaches the code it
  stands in for, does too.
- **Anything that makes CI check less:** a lowered coverage threshold in
  `jest.config.js` or `codecov.yml`, `|| true`, `continue-on-error`, a
  narrowed lint or test path, a skip condition in the change detection, or a
  job condition that can leave a required check unreported (the Required
  Status Check Invariant in CLAUDE.md).
- **Workflows.** The least `permissions` that do the job, no text from a pull
  request (title, body, branch name) in a `run:` step, and no secret or cloud
  credential reachable from code a pull request controls.
- **Comments and logging.** Comments follow the Comment Policy in CLAUDE.md.
  Function code logs through the shared structured logger, never `console.*`.
- **Documentation that has to move with the code**, as the `docs-sync-check`
  skill lists it: a new pattern that CLAUDE.md does not describe, or a
  described pattern the change breaks.
- **What the pull request says against what the diff does.** A claim under
  "Summary" without a test or a step under "Test plan" is a finding.

## Leave alone

- `package-lock.json` and `docs/package-lock.json`, apart from checking that a
  change to them is expected.
- `apm.lock.yaml` and the APM-managed skills (`.claude/skills/commit`,
  `create-pr`, `create-issue`, `debug-ci`), apart from checking that a change
  to them comes from `apm install` after a version bump in `apm.yml` and not
  from a hand edit.
- Formatting and import order, which `npm run lint` and `npm run format`
  decide.

## Keep it short

Report each finding once, with the file and line and what would go wrong.
After a fix, review only what changed. Stop after three rounds and leave what
is still open to the person who merges.

## On the pull request

The `Review` workflow runs this review on every pull request that is not a
draft and writes each finding as a review thread. A round is a head commit
that it judges. On every run it first settles its open threads: it resolves a
thread that the head commit fixes or that the author's answer refutes, and
leaves the others open for the author or, after "For the owner:", for the
owner. Then it reviews what changed since the commit it judged last. A thread
the owner resolves is a decision that it does not reopen. Renovate's pull
requests get "Review result" without a review; the owner reads them in the
weekly Renovate triage.

### What the agent of the workflow answers

The agent reads the pull request with `gh pr view` and `gh pr diff`. Most
changes here are written by an agent and merged by one person, who relies on
the review to say what is wrong or unproven. CLAUDE.md describes the
architecture and the patterns the code follows; treat it as the documented
behaviour.

1. Does the description follow the template (Summary, Test plan), and is it
   honest? Every claim under "Summary" needs a test in the diff or a step
   under "Test plan". A step left unchecked was not done; the description has
   to say so rather than claim the result.
2. Does the change keep to the patterns CLAUDE.md documents, and does
   CLAUDE.md still describe the code? A change of a documented pattern that
   CLAUDE.md does not follow is a finding.
3. Does a fix come with a test that would fail without it? Read the changed
   tests before the code: assertions that are weaker than before, tests that
   would pass without the change, removed or skipped tests, each without a
   reason in the description.
4. The points under "Look at" above.
5. Does the pull request keep to one purpose, to the branch and commit
   conventions of CLAUDE.md, and is its title and body in English?

On code that did not change since the round before, it raises a new finding
only for these kinds: private data as "Private data" above describes it,
anywhere in the pull request; a claim under "Summary" that the code
contradicts, or that has neither a test that reaches it nor a step under
"Test plan"; something that makes CI check less. From round 4 on it raises no
new finding of any other kind, also on changed code, and puts what it would
have raised into "human" for the person who merges.

It gets the results of the two required checks on the head commit: "test"
(the Test workflow's lint and coverage-gated tests) and
"terraform/plan/staging" (the staging Terraform plan). Both pass without
running their work on a pull request that touches nothing they check, so a
pass there says nothing about code they skipped. The plan itself is in the
job log of the Terraform Plan run, which the agent cannot read.

Its result:

- "evidence": "holds" when what the description claims is shown by tests or
  by a step under "Test plan", "has_gaps" when some of it is not, and
  "does_not_hold" when the change does not do what it claims or breaks a
  pattern CLAUDE.md documents.
- "requirements": always empty. This repository has no specifications yet.
- A finding says what would go wrong and what would make it right. A finding
  about the description goes on the line closest to it in the code.
- "human": in plain words, every change under `terraform/` or
  `.github/workflows/` and anything touching IAM or billing (a merge deploys
  it to staging, and the owner reads the plan in the Terraform Plan run's
  log), the state of the checks, and anything it could not judge.

It reads this file and CLAUDE.md as they are on the base branch, so a pull
request that changes them is reviewed by the rules it replaces. A pull
request that changes the `Review` workflow itself is not reviewed by it, and
the person who merges reads it in full.
