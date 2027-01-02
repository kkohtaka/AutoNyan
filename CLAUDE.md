# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

AutoNyan is a Google Cloud Functions project built with TypeScript and managed with Terraform. The project demonstrates an event-driven, serverless document processing pipeline featuring Google Drive integration, Vision API text extraction, Firestore data persistence, and automated CI/CD workflows.

## Architecture & Pipeline

### Event-Driven Architecture

AutoNyan implements a 4-stage event-driven pipeline:

```mermaid
graph LR
    A[1. Discovery] --> B[2. Preparation]
    B --> C[3. Extraction]
    C --> D[4. Persistence]
```

**Pipeline:** Cloud Scheduler → Drive scan → Document prep → Vision API → Firestore

**Pipeline Flow:**

1. **Drive Discovery**: Scans Google Drive folders on schedule, discovers documents
2. **Document Preparation**: Downloads files from Drive, copies to Cloud Storage
3. **Text Extraction**: Processes documents with Vision API for OCR
4. **Data Persistence**: Stores extracted text and metadata in Firestore

**Event Trigger Types:**

- **Scheduled**: Cloud Scheduler triggers periodic scans (Stage 1)
- **PubSub**: Message-based triggers between discovery and preparation (Stages 1→2)
- **Storage**: Object finalization events trigger processing (Stages 2→3, 3→4)

**Key Architectural Principles:**

- **Asynchronous**: All stages communicate via events, not direct calls
- **Loosely Coupled**: Functions can be deployed, scaled, and updated independently
- **Reliable**: Automatic retry policies on all event triggers
- **Scalable**: Auto-scaling from 0 to configured maximum instances

### Code Organization

**Workspace Structure:**
```
src/
├── functions/          # npm workspaces - one per Cloud Function
│   ├── drive-scanner/
│   ├── doc-processor/
│   ├── text-vision-processor/
│   └── text-firebase-writer/
└── shared/            # Shared utilities library
```

**Each function workspace contains:**
- `index.ts` - CloudEvent handler implementation
- `index.test.ts` - Unit tests with mocked GCP services
- `package.json` - Dependencies and scripts
- `tsconfig.json` - TypeScript configuration

**Shared library (`src/shared`) provides:**
- CloudEvent parameter parsing
- Input validation utilities
- Common error handling patterns
- TypeScript types for events

**Infrastructure mirrors code structure:**
```
terraform/
├── modules/           # One module per Cloud Function
│   ├── drive-scanner/
│   ├── doc-processor/
│   ├── text-vision-processor/
│   └── text-firebase-writer/
└── main.tf           # Orchestrates modules
```

## Common Commands

Commands are organized by workflow. See `package.json` for the complete list.

### Build & Test Workflow
```bash
npm run build              # Build all function workspaces
npm test                   # Run all tests
npm run test:coverage      # Run with coverage thresholds
npm run clean              # Remove build artifacts
```

### Code Quality Workflow
```bash
npm run lint               # Lint all code (TypeScript, YAML, Terraform, JSON, Shell)
npm run format             # Format all code with Prettier/terraform fmt
npm run lint:ts            # TypeScript-specific linting
npm run lint:terraform     # Terraform validation and linting
```

### Infrastructure Workflow
```bash
# Set environment (staging is default)
export ENVIRONMENT=staging  # or 'production'

npm run terraform:init     # Initialize backend (-reconfigure switches environments automatically)
npm run terraform:plan     # Preview infrastructure changes
npm run terraform:apply    # Apply changes to GCP
npm run terraform:validate # Validate configuration without backend
npm run terraform:destroy  # Destroy all infrastructure (caution)
```

Each command reads `terraform/environments/${ENVIRONMENT}.tfvars` (gitignored).
Create this file from `terraform/terraform.tfvars.example` for each environment.

### Deployment Workflow
```bash
npm run deploy             # Full deployment: build + terraform apply
```

### Setup Workflow
```bash
npm run setup:terraform-backend    # Create GCS bucket for Terraform state
npm run setup:github-actions       # Configure Workload Identity Federation
npm run setup:terraform-variables  # Interactive variable configuration
npm run setup:share-drive-folders  # Share Drive folders with the environment's Drive identities (bootstrap, once per environment)
```

## Development Patterns

### CloudEvent Handler Pattern

All Cloud Functions use CloudEvent handlers (not HTTP handlers):

```typescript
import { CloudEvent } from '@google-cloud/functions-framework';
import { MessagePublishedData } from '@google/events/cloud/pubsub/v1/MessagePublishedData';

interface MyEventData extends Record<string, unknown> {
  requiredField: string;
  optionalField?: string;
}

const myFunctionHandler = async (
  cloudEvent: CloudEvent<MessagePublishedData>
): Promise<Result> => {
  // Parse PubSub event data
  const { data: messageData } = parsePubSubEvent<MyEventData>(cloudEvent);

  // Validate required fields
  validateRequiredFields(messageData, ['requiredField']);

  // Business logic here

  return {
    message: 'Success',
    // ...other result fields
  };
};

// The exported name is the Terraform entry point. The wrapper accepts the
// framework's second `context` argument and makes the event ID available to
// the logger and to failure notifications for the whole invocation.
export const myFunction = withEventContext(myFunctionHandler);
```

**Event context:** the handlers run with the framework's legacy event
signature, which passes `(data, context)`; `cloudEvent.id` is *not* set in
production even though test fixtures carry one. `withEventContext` stores
`context.eventId` in an `AsyncLocalStorage` for the duration of the
invocation, and every structured log line written inside it carries the ID
under `logging.googleapis.com/labels.event_id`, next to the framework's own
`execution_id`. The wrapper keeps an arity of 2 on purpose: the framework
treats a legacy handler with more than two parameters as callback-style and
never resolves it. Tests exercise the context by passing a second argument
(`handler(event, { eventId: '...' })`).

**For Storage-triggered functions:**

```typescript
import { CloudEvent } from '@google-cloud/functions-framework';
import { StorageObjectData } from '@google/events/cloud/storage/v1/StorageObjectData';

export const myStorageFunction = async (
  cloudEvent: CloudEvent<StorageObjectData>
): Promise<Result> => {
  const file = cloudEvent.data;
  const bucketName = file.bucket;
  const fileName = file.name;

  // Process the file
};
```

### Shared Utilities Pattern

Use the shared library for common operations:

```typescript
import {
  parsePubSubEvent,
  validateRequiredFields,
  createErrorResponse,
  handleStageFailure,
  ValidationError,
  ParameterParsingError,
} from 'autonyan-shared';

// Parse PubSub CloudEvent to typed data
const { data, attributes } = parsePubSubEvent<MyDataType>(cloudEvent);

// Validate required fields (throws ValidationError if missing)
validateRequiredFields(data, ['field1', 'field2']);

// Create error responses
try {
  // ...
} catch (error) {
  throw createErrorResponse('Operation failed', error);
}

// End every handler's catch block with handleStageFailure, which holds the
// pipeline's retry contract in one place. With `acknowledge`, a permanent
// failure (isPermanentError) publishes a failure notification (through
// publishFailureNotification, which reads NOTIFICATION_TOPIC, stamps the
// event ID and swallows a failed publish) and returns the "skipped" message; anything else is logged and rethrown as
// "<label> failed: ..." so the trigger retries it. A stage with no permanent
// failures omits `acknowledge`, and every failure is rethrown. The stage that
// delivers failure notifications passes `acknowledge: { notification: false }`,
// which acknowledges a permanent failure without publishing one.
try {
  // ...
} catch (error) {
  const message = await handleStageFailure(error, {
    context: 'myFunction',
    label: 'My function',
    acknowledge: {
      // A factory, so only a permanent failure constructs a client; the
      // client is the caller's because the shared code is copied into every
      // function at build time.
      pubsub: () => new PubSub(),
      notification: { stageName: 'my-function', fileId },
    },
  });
  return { message, /* the handler's zeroed result */ skipped: true };
}
```

### Pipeline Message Pattern

Every message one stage publishes to another is declared once, in the shared
library, together with its `operation` attribute name. The producer types the
object it publishes with that interface, and the consumer parses into the same
one. Neither side declares its own copy. The JSON on the wire is the contract
between two revisions during a deploy, so a field is never renamed or made
required after the fact, and no field exists only for a test. The shared library
holds the type of the stored extracted-text document. Readers see every field
as optional, because older documents lack newer fields.

### Testing Pattern

**Test structure:**
- Mock all Google Cloud services (Drive API, Storage, PubSub, Vision API)
- Create CloudEvent test fixtures
- Test both success and error paths
- Maintain coverage thresholds (enforced in CI)

**Example test pattern:**

```typescript
import { CloudEvent } from '@google-cloud/functions-framework';

describe('myFunction', () => {
  it('should process valid event', async () => {
    // Create mock CloudEvent
    const cloudEvent: CloudEvent<MessagePublishedData> = {
      // ...CloudEvent structure
      data: {
        message: {
          data: Buffer.from(JSON.stringify({ requiredField: 'value' })).toString('base64'),
        },
      },
    };

    // Execute function
    const result = await myFunction(cloudEvent);

    // Assert results
    expect(result.message).toBe('Success');
  });

  it('should handle missing required fields', async () => {
    // Test with invalid data
    // Expect ValidationError
  });
});
```

### Terraform Module Pattern

Each function has its own module directory, and that module is a thin wrapper
around the generic `terraform/modules/function` module. The generic module
creates what every function shares: the runtime service account, its grants,
the optional Drive-identity binding, the source archive, and the function with
its event trigger and retry policy. The wrapper keeps what is particular to the
function: its trigger topic, any resource of its own (a key, a secret), its
inputs, and the outputs other modules read.

```hcl
# terraform/modules/my-function/main.tf
resource "google_pubsub_topic" "my_function_trigger" {
  name = "${var.environment}-my-function-trigger"
}

module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "my-function"  # Function name without the environment prefix; also names the source archive
  description = "What the function does (${var.environment})"
  entry_point = "myFunction"   # Must match the exported function name in the implementation
  service_account = {
    account_id   = "${var.environment}-my-function-sa"
    display_name = "My Function Service Account (${var.environment})"
    description  = "Service account for my-function Cloud Function"
  }

  max_instance_count    = 10
  available_memory      = "512Mi"
  timeout_seconds       = 300
  environment_variables = { NEXT_STAGE_TOPIC = var.next_stage_topic_name }

  # Exactly one of trigger_topic_id and trigger_bucket
  trigger_topic_id = google_pubsub_topic.my_function_trigger.id
  trigger_region   = var.region

  # Least privilege: one entry per grant the code needs
  project_roles    = ["roles/datastore.user"]
  bucket_roles     = { documents = { bucket = var.document_storage_bucket_name, role = "roles/storage.objectViewer" } }
  publisher_topics = { next_stage = var.next_stage_topic_name }

  # Only for a function that calls the Drive API; also sets DRIVE_IDENTITY_EMAIL
  drive_identity = {
    name  = var.drive_identity_service_account_name
    email = var.drive_identity_service_account_email
  }
}
```

- The keys of `bucket_roles` and `publisher_topics`, and the role strings in
  `project_roles`, become part of resource addresses. Renaming one destroys
  and recreates that grant, so pick a stable key up front.
- An existing resource moved into the generic module keeps its address only
  through a `moved` block in the wrapper. Without one, Terraform destroys and
  recreates it, which for a service account breaks every grant made to it
  outside Terraform (Drive sharing, domain-wide delegation). Keep the blocks
  until every environment has applied them.
- The generic module deploys the function only after its grants exist. An
  ordering on a resource outside the module has to go through a value the
  function reads; a `depends_on` on the module call cycles whenever that
  resource needs the module's service account.

### Specification Vectors Pattern

Some pure shared functions are also specified as a Lean model under `spec/`
(a pilot, see ADR 0001). The model generates a committed table of cases that a
Jest suite checks the implementation against. Changing a modeled function
means regenerating the table (`npm run spec:lean`) in the same change, and
updating the model first when the intended behavior changed. Which functions
are modeled, what is proved, and how to run it is in `spec/lean/README.md`.

### Comment Policy

Comments (in code, Terraform, and CI workflows) follow these project rules:

- **Explain "why", not "what".** A comment that restates what the next line
  obviously does is removed. Keep comments that capture rationale a reader
  cannot recover from the code — a non-obvious decision, constraint, or
  footgun.
- **No redundant comments.** Drop any comment that duplicates an adjacent
  `echo`/log line, a self-documenting variable name, or text already written
  in this document.
- **Single source of truth for rationale.** Document a design rationale in
  exactly one place — usually this `CLAUDE.md` — and have the code carry only
  a short pointer or a local warning, never a second copy that must be kept in
  sync.
- **Keep-or-remove judgment.** When deciding whether a comment earns its place,
  weigh its maintenance cost (concrete names — file paths, patterns, resource
  names — drift and go stale) against its benefit (readability and preventing a
  future maintainer from making a breaking change). Keep it only when the
  benefit clearly wins.

### Test-Support Code Policy

Production code paths must not carry code whose only purpose is to serve the
test suite.

- **No test-only data on production payloads.** Never add a field to an event
  payload, to an object's metadata, or to a function's interface purely so a
  test can observe or steer behavior. Threading such a flag through an
  event-driven pipeline spreads a test concern across every stage it crosses,
  and across a Storage-triggered hop it needs a side channel that becomes a
  production failure mode of its own.
- **Behavior that differs by environment is configuration.** When a test run
  and a real run must behave differently, express the difference as an
  environment variable set per environment in the function's Terraform module
  (see Environment Variables Pattern), defaulted in code to the production
  value. A deployment-scoped setting is a unit the infrastructure already has;
  a run-scoped flag is not.
- **Tests assert on what production already emits.** Prefer the structured log
  entries, stored documents, and messages the pipeline produces anyway. A field
  added only to make an assertion possible has to earn its place on operational
  merit instead.
- **No comment that names the test.** A comment explaining that a line exists
  because a test asserts it is the marker of exactly the coupling this policy
  forbids (see Comment Policy).

### Private Data Policy

This repository is public, while the documents the pipeline handles live in the
maintainer's private Drive. Nothing that identifies that Drive or its contents
may reach an **outward-facing artifact**: an issue, a pull request, a comment or
review reply, a commit message, committed code, a test fixture, documentation,
or a Slack message.

**Never put into such an artifact:**

- **Drive structure** — file names (original or generated by a rename), folder
  names including category folder names, Drive file and folder IDs, and how the
  folders are laid out.
- **Document content** — extracted text, what a document is or who issued it,
  classification results and reasoning, summaries, calendar event details, and
  notification bodies.
- **Environment values kept out of the repository on purpose** — the project
  id, any value from the gitignored `terraform/environments/*.tfvars` (the scan
  schedule among them) or a GitHub Environment secret, and resource names
  derived from them (bucket names embed the project id).

Logs, Firestore documents, and Drive listings read while debugging carry all of
the above. Quoting them in the conversation with the maintainer is fine;
carrying them into an artifact is not.

**Describe an incident by its shape instead.** Counts, sizes, and error classes
reproduce a bug without identifying the document: "a ~200-page PDF produced 11
shards and 11 classifications that disagreed across 3 categories" is the same
evidence the file name and the category names would have been. Use placeholders
(`<fileId>`, `<category A>`) where a value's role matters, and paraphrase an
error message whose text embeds a file or folder name.

**Re-read every draft against the list above before filing or posting**, and
treat a value as private when in doubt. This applies to the APM-managed skills
too: they cannot carry a repository-specific rule themselves, so this section
is where it lives for them.

## Development Workflows

These workflows are implemented as skills under `.claude/skills/`. Invoke the
skill rather than following steps by hand — each skill discovers the current
repo layout and keeps the procedure in one place. The notes below capture only
the knowledge a skill cannot rediscover.

**APM-managed skills:** the `commit`, `create-pr`, `create-issue`, and
`debug-ci` skills are installed from the shared
[kkohtaka/agent-skills](https://github.com/kkohtaka/agent-skills) package via
APM (`apm.yml` + `apm.lock.yaml`; run `apm install --target claude` after a
version bump). Never hand-edit those four skill directories — the next
`apm install` overwrites them. Change them in the package repo, tag a release,
and bump the pin in `apm.yml`. All other skills are owned by this repository.

### Feature Development

Work on a `feature/` or `fix/` branch, never on master. The end-to-end loop is a
chain of skills: make changes → `quality-gate` (lint, format check,
coverage-gated tests) → `commit` → `create-pr`. The branch, commit, and PR
conventions those skills enforce are in the Git Workflow Rules below.

### Adding a New Function

Use the `add-function` skill — it scaffolds the `src/functions/<name>/` npm
workspace, the `terraform/modules/<name>/` module, the `terraform/main.tf`
wiring, and **both** CI matrices in `.github/workflows/test.yml`. The pipeline is
event-driven, so a new stage becomes reachable only once its event trigger is
wired to the upstream/downstream topic or bucket (see Architecture above).

### Infrastructure Change

Edit Terraform under `terraform/`, then review with the `terraform-plan-review`
skill before applying. The review must catch unexpected resource changes, data
loss (e.g. a bucket with `force_destroy = false` being replaced), and IAM that
violates least privilege. Applying to staging is the `deploy-staging` skill;
production deploys via a version tag (see CI/CD Pipeline below). Never
`terraform apply` without reviewing the plan first.

### Debugging

**Local:** function source logs via the shared structured logger
(`src/shared/logger.ts`), not bare `console.*` (enforced by `no-console:
error`). The logger writes one JSON line per entry to stdout/stderr, which the
Cloud Functions runtime forwards to Cloud Logging; nothing is stripped at build
time (the build is plain `tsc`). Run functions against test events with all GCP
services mocked.

**Deployed function:** use the `debug-function-logs` skill — it reads logs with
`gcloud`, or through the Cloud Logging MCP server where `gcloud` is absent, and
maps findings to the common failure modes (timeout → module config, permission
error → service-account IAM, event not triggering → trigger / PubSub-Storage
permissions, module not found → workspace build output).

**CI failures:** use the `debug-ci` skill.

### In a Cloud Session

The workflows above also run from a Claude Code on the web cloud session, which
starts with only Node.js and a fresh clone: no `gh`, no `gcloud`, no Terraform
state access, and restricted network egress. `REMOTE_SESSION_SETUP.md` holds the
access model, the bootstrap, and the network constraints — this section records
only what changes for the workflows and skills above, so the reasoning stays in
one place.

**How each workflow differs:**

- **Feature Development** — unchanged once the `SessionStart` bootstrap has run:
  edit, `quality-gate`, branch, commit, open the pull request. `commit` is
  `git`-only and `create-pr` probes for `gh` and falls back to the GitHub MCP
  server, so the loop no longer breaks at its ends.
- **Adding a New Function** — unchanged; `add-function` only writes files.
- **Infrastructure Change** — split in two. Editing Terraform and running
  `npm run lint:terraform` work; `terraform plan` and `apply` do not, since
  neither the state backend nor the gitignored `terraform/environments/*` files
  are reachable. Review reads the plan a pull request already produced, and
  applying is delegated to the Deploy workflow.
- **Debugging** — deployed-function logs come from the Cloud Logging MCP server
  rather than `gcloud`. CI failures use `debug-ci` as usual; it reads the run,
  its jobs, and its logs through the GitHub MCP tools on this route.
- **Renovate triage** — works, reading and merging through the GitHub MCP tools.

**Per-skill availability:**

| Skill | Cloud session | Note |
| --- | --- | --- |
| `add-ci-role` | Different path | Editing the `ROLES` array and this document works; applying the grant needs `gcloud` and project-level IAM — devcontainer only |
| `add-function` | Works as-is | Writes files only |
| `commit` | Works as-is | Uses `git` only — needs neither `gh` nor the GitHub MCP server |
| `create-issue` | Different path | Probes for `gh`, falls back to the GitHub MCP server; the label set comes from the REST endpoint, which no MCP tool exposes |
| `create-pr` | Different path | Probes for `gh`, falls back to the GitHub MCP server; `git push` itself works on either route |
| `daily-triage` | Unavailable | The scheduled triage, run once a day by an Orca worker with `gh` (`docs/adr/0001-move-daily-triage-to-orca.md`); deliberately single-route (`CONVENTIONS.md` §4.8 exception), so it has no cloud-session path |
| `debug-ci` | Different path | Probes for `gh`, falls back to the GitHub MCP server for runs, jobs, and job logs |
| `debug-function-logs` | Different path | Reads through the Cloud Logging MCP server; needs the connector and the project id (below) |
| `deploy-staging` | Different path, partial | Follows a Deploy run and reports its outcome, but cannot start one (below) |
| `docs-sync-check` | Works as-is | Needs only `git` |
| `e2e-verify` | Unavailable | Needs an interactive Drive login (below) |
| `lint-fix` | Works as-is | After the bootstrap installs the linters |
| `quality-gate` | Works as-is | After the bootstrap installs the linters |
| `renovate-triage` | Different path | GitHub MCP tools instead of `gh`; its `debug-ci` delegation works on this route |
| `resolve-issue` | Different path | Reads the issue through the GitHub MCP tools; the `create-pr` step it delegates to works on this route |
| `terraform-plan-review` | Different path | Reads the plan from the plan run's job log |
| `test-fix` | Works as-is | After the bootstrap installs dependencies |

**Constraints that remain, and what causes each:**

- **No `gh`.** No longer a blocker: since agent-skills `v0.2.0` the four
  APM-managed skills probe for `gh` and fall back to the GitHub MCP server. The
  probe is what selects the route, so nothing here needs to know which
  environment it is in. Any further fix still belongs in the
  `kkohtaka/agent-skills` package — editing those four skill directories in this
  repository is overwritten by the next `apm install`.
- **No Google Cloud credential in the session.** Cloud environments have no
  secrets store, so a service account key must never be placed in one. This is a
  deliberate design constraint, which is why reads go through a managed
  connector and writes go through the Actions pipeline.
- **The Cloud Logging connector is configuration, not code.** The OAuth client,
  the IAM grant, and adding the server produce no pull request. The project id
  is a second prerequisite: it has no default in Terraform and lives in a
  gitignored tfvars file, so a cloud session must be told it rather than
  discovering it the way the `gcloud` path does.
- **A session cannot dispatch a workflow.** Dispatching needs the Actions
  **write** permission; the session's GitHub App token is read-only for Actions,
  while every read against Actions works. So a deploy is started by the user and
  followed by the session.
- **Interactive Drive login cannot run headless.** This is what rules out the
  E2E suite and `npm run setup:share-drive-folders`.

**One gotcha when reading CI state through MCP:** check runs and commit statuses
are different APIs, and `terraform/plan/staging` is reported as a *commit
status*. Reading only check runs shows a pull request as fully green when a
required check is still pending — see the Required Status Check Invariant below.

## Infrastructure Patterns

### Terraform Backend Pattern

**Remote state in Cloud Storage:**
- State bucket created via `npm run setup:terraform-backend`
- Backend configured in `terraform/backend.tf`
- State locking prevents concurrent modifications
- Shared state enables team collaboration

### Service Account Pattern

**Least privilege per function:**
- Each function has dedicated service account
- IAM roles granted only for required operations
- Drive access borrowed from an environment-scoped Drive identity, never held by the function's own account (see Google Drive Integration)
- Storage access scoped to specific buckets

**Example IAM pattern:**
```hcl
# Storage read access
resource "google_project_iam_member" "function_storage_viewer" {
  project = var.project_id
  role    = "roles/storage.objectViewer"
  member  = "serviceAccount:${google_service_account.function_sa.email}"
}

# PubSub publish access
resource "google_project_iam_member" "function_pubsub_publisher" {
  project = var.project_id
  role    = "roles/pubsub.publisher"
  member  = "serviceAccount:${google_service_account.function_sa.email}"
}
```

### Multi-Environment Pattern

**Staging and Production environments:**
- Resources are prefixed with environment name (e.g., `staging-drive-scanner`, `production-drive-scanner`)
- Separate Terraform state files per environment (`terraform/state/staging/`, `terraform/state/production/`)
- Environment Secrets in GitHub: same secret names (`DRIVE_FOLDER_ID`, etc.) defined in each Environment
- Allows independent deployment and testing

**GitHub Environment Secrets setup:**
Each environment (`staging`, `production`) should have these secrets with the same names:
- `DRIVE_FOLDER_ID` - Google Drive folder to scan
- `CATEGORY_ROOT_FOLDER_ID` - Root folder for categorized files
- `UNCATEGORIZED_FOLDER_ID` - Folder for uncategorized files
- `BILLING_ACCOUNT_ID` - Cloud Billing account ID (format: XXXXXX-XXXXXX-XXXXXX)
- `NOTIFICATION_FROM_EMAIL` - Sender email address for processing notifications

**Environment variable in Terraform:**
```hcl
variable "environment" {
  description = "Deployment environment (staging or production)"
  type        = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "Environment must be either 'staging' or 'production'."
  }
}
```

### Resource Naming Convention

**Consistent naming across resources:**
- Functions: `{environment}-{stage-name}` (e.g., `staging-drive-scanner`, `production-doc-processor`)
- Service Accounts: `{environment}-{function-name}-sa`
- PubSub Topics: `{environment}-{function-name}-trigger`
- Storage Buckets: `{project-id}-{environment}-{purpose}`
- Terraform Modules: Match function names (environment passed as variable)

### Environment Variables Pattern

Functions receive configuration via environment variables set in Terraform:

```hcl
service_config {
  environment_variables = {
    NODE_ENV   = "production"
    PROJECT_ID = var.project_id
    TOPIC_NAME = var.next_stage_topic_name
  }
}
```

Read them through the shared configuration module, which also holds the
Firestore collection names:
```typescript
// Optional: read process.env directly, with the default in code.
const topicName = process.env.TOPIC_NAME || 'default-topic';
// Required: requireEnv / requireEnvs throw ConfigurationError, which is not
// a permanent error, so the handlers retry it: a misconfigured deployment is a
// mistake a redeploy fixes, and retrying keeps the events until then instead
// of dropping them. Any other "the deployment is misconfigured" check (an
// unusable value, not only a missing one) throws ConfigurationError too.
const nextTopic = requireEnv('NEXT_STAGE_TOPIC');
const firestore = new Firestore({ databaseId: getFirestoreDatabaseId() });
const docs = firestore.collection(EXTRACTED_TEXTS_COLLECTION);
```

## GitHub Actions CI/CD Pipeline

### Pipeline Security Model

**Workload Identity Federation:**
- No service account keys stored in GitHub
- GitHub Actions authenticates via identity federation
- Configured via `npm run setup:github-actions`

**PR Author-Based Permissions:**
- **Repository Owner PRs**: Full pipeline access (test → plan → build)
- **Renovate PRs**: Auto-triggered with smart detection (skips Terraform if only docs/workflows changed)
  - Renovate uses GitHub App token generated via `actions/create-github-app-token`
  - PRs are created by the GitHub App bot user
- **External PRs**: Testing only (no infrastructure access)
- **Manual Override**: Comment `/terraform plan` to trigger infrastructure validation (owners only)

### Pipeline Stages

**Stage 1: Test Workflow**
- Runs on all PRs and pushes to master
- Linting (TypeScript, YAML, Terraform, JSON, Shell)
- Unit tests with coverage thresholds
- Formatting checks

**Stage 2: Terraform Plan Workflow (Staging)**
- Auto-triggered after Test success (for owner/Renovate PRs)
- Plans against **staging** environment
- Smart detection: skips if only non-infrastructure files changed
- Validates Terraform configuration
- Posts a PR comment with the plan's outcome and a link to the run. The plan
  text itself stays in the job log — it is not in the comment and not uploaded
  as an artifact, so reviewing a plan from outside the run means reading that log

**Stage 3: Build Workflow**
- Auto-triggered after Terraform Plan success
- Builds function deployment packages
- Creates zip archives for Cloud Functions

**Stage 4: Deploy to Staging**
- Auto-triggered after successful Terraform Plan on master branch
- Deploys to **staging** environment
- Uses staging Environment Secrets

**Stage 5: Deploy to Production**
- Triggered by version tag push (e.g., `v1.0.0`)
- Deploys to **production** environment
- Uses production Environment Secrets
- Semver format required: `v<major>.<minor>.<patch>`

**Note:** Stages 4 and 5 use a unified Deploy workflow (`deploy.yml`) with environment-based configuration.

**Deployment Flow:**
```
PR → Test → Terraform Plan (staging)
         ↓
master merge → Deploy to Staging
         ↓
git tag v1.0.0 → Deploy to Production
```

### AI Review

An agent that did not write the change reviews every non-draft pull request
and posts each finding as a review thread; the commit status `Review result`
fails while a finding waits for the author. The review is the reusable
workflow of `kkohtaka/spec-review`, called from a short Review workflow and
pinned to the commit of a release. `REVIEW.md` at the repository root holds
what this repository's review looks at, and the agent reads it and this
document from the base branch, never from the pull request.

- **Answering a finding:** fix it and push, or reply in the thread; a reply
  that starts with "For the owner:" hands the thread to the owner. The next
  run settles the threads it can, and the owner settles the rest.
- **Who is not reviewed:** pull requests from forks (no secrets), Renovate's
  (they get a successful `Review result` without a review), and a pull
  request that changes the Review workflow itself, which the owner reads in
  full.
- **What it trusts:** the pin. The called workflow builds its tool from the
  pinned commit and runs the agent with the `CLAUDE_CODE_OAUTH_TOKEN` secret
  of the `claude-review` environment, read-only. A pull request can change
  what runs with the token only by changing a workflow file, which the worker
  GitHub App cannot push. Renovate proposes new releases of the pin and
  leaves them for the owner instead of merging them itself.

### Smart Detection Logic

Both the Test workflow (`test.yml`) and the Terraform Plan workflow (`terraform-plan.yml`) skip unnecessary work when a PR only touches code-unrelated files (docs, skills, IDE config), so Renovate dev-dependency bumps and skill/docs edits do not run the full lint/test matrix or Terraform plan.

The exact detection rules live in the workflows' change-detection steps — Test in its `detect-changes` job, Terraform Plan in its detect step — and the comments there explain why each workflow scopes "relevant" differently. Treat those steps as the source of truth rather than restating the patterns here.

### Required Status Check Invariant

**Every required status check in the `master` ruleset must be reported for all PRs the ruleset applies to — including code-unrelated ones.** A skip path (smart detection, gating, or any conditional that prevents a job from running) must still post a terminal status for each required check; it must never leave a required check perpetually pending, or the PR is stuck `BLOCKED` even when all jobs that ran are green.

The ruleset requires two contexts, each reported by a distinct workflow:

- **`test`** — reported by the aggregation `test` job in `.github/workflows/test.yml`. It runs with `if: always()` and reports success even when the lint/test matrix was skipped for a code-unrelated PR.
- **`terraform/plan/staging`** — reported by the `report-plan-status` job in `.github/workflows/terraform-plan.yml`. That workflow self-skips the actual plan for no-infrastructure PRs but still posts `success`. For PRs it is dispatched by the `trigger-terraform-plan` job in `test.yml`, which therefore must still fire when `test` succeeded even if the matrix was skipped.

**Two distinct ways the invariant breaks — check a change against both:**

- **Skipping.** A conditional cascades a skip into the job that reports the check, so nothing posts it. This was the regression in #344: a skip cascade left `terraform/plan/staging` unreported on code-unrelated PRs. Guard with `if: always()` plus an explicit conclusion, not with `needs` alone.
- **Eviction.** A concurrency group holds exactly one *pending* entry: queueing a third run cancels the second, and a cancelled run never reaches its reporting step. This was #413, observed when a Renovate batch dispatched several staging plans within the same minute. `cancel-in-progress: false` does not help — it protects a *running* entry, and cannot express a queue deeper than one. **The reporter for a required check must therefore sit outside any concurrency group its target job belongs to.** `terraform-plan.yml` does this by declaring `terraform-staging` per job rather than per workflow, so eviction cancels only the plan job while `report-plan-status` survives to post a terminal state. Clearing the `error` status that leaves behind differs by target: a pull request takes the owner-only `/terraform plan` comment, while master has no pull request to comment on and needs Terraform Plan (Staging) re-dispatched from the Actions tab (`workflow_dispatch`, no inputs).

Serialization itself is not the problem and must stay: plan and apply share one Terraform state lock in GCS, so the `terraform-staging` group cannot be keyed per pull request. What must never be inside the group is the *reporting*.

### Debugging CI/CD Workflows

Use the `debug-ci` skill to investigate a red check. It resolves the target PR
or run, drills into the failed jobs and matrix entries with `gh`, extracts the
relevant log excerpt, and reports a diagnosis. When it falls back to the GitHub
API log archive, the request needs an `Authorization: token …` header —
`Bearer` returns 401 "Bad credentials". The skill is read-only; fixes are
delegated to `lint-fix` / `test-fix`.

## Google Drive Integration

### Drive Identity Pattern

**Drive access is an environment fixture, not a per-function artifact:**
- Drive API doesn't support project-level IAM, so folder access can only be granted by sharing
- Each environment has two Drive identities, created by the `drive-access` Terraform module: a **writer** identity shared on the folders as `writer`, and an **organizer** identity shared as `fileOrganizer`
- The folders are shared with those two identities once, at environment bootstrap; no function's own service account is ever shared
- A function that calls the Drive API borrows the identity it needs. Its Terraform module binds `roles/iam.serviceAccountTokenCreator` on that identity (on the identity itself, never project-wide) to the function's runtime account and sets `DRIVE_IDENTITY_EMAIL` to the identity's email; the code builds its Drive client with `createDriveAuth(scopes)` from the shared library, which impersonates that identity
- Functions that do not call the Drive API get no binding and no variable

**Why this shape:** sharing a per-function account had to happen by hand *after* the deploy that put the function live, and a forgotten share failed silently — Drive answers a folder the caller cannot see with an empty listing, not an error. With the identities shared up front, adding a Drive-consuming function is a Terraform-only change (the binding and the variable), and a missing binding fails the function's first Drive call with an IAM error visible in Cloud Logging.

**Guardrails:**
- `createDriveAuth` throws when `DRIVE_IDENTITY_EMAIL` is unset. There is deliberately no fallback to the runtime account's own credentials — that would reproduce the silent empty listing the pattern exists to remove
- Bind token-creator with `google_service_account_iam_member` on the target identity, never with a project-level binding
- Trade-offs accepted: Drive audit logs attribute activity to the shared identity (the calling function is identifiable from Cloud Logging), and each cold start mints one impersonated token through the IAM Credentials API, cached by the auth library

**Environment bootstrap (once per environment, same class as `setup:terraform-backend`):**
1. Deploy infrastructure: `npm run deploy` — creates the identities and the bindings
2. Authenticate with Drive scope (required once per machine):
   ```bash
   gcloud auth login --enable-gdrive-access
   ```
   Note: `gcloud auth application-default login` does NOT work for Drive API — Google blocks unverified apps requesting Drive scope via ADC.
3. Share the Drive folders with the two identities. The script reads their
   emails from `terraform output`, which answers from whichever state the last
   `terraform init` selected, so initialize the same environment first — the
   script refuses to run on a mismatch rather than pairing one environment's
   folders with another's identities:
   ```bash
   # staging uses values from terraform/environments/staging.tfvars
   npm run terraform:init
   npm run setup:share-drive-folders

   # production reads terraform/environments/production.tfvars; pass
   # DRIVE_FOLDER_ID / CATEGORY_ROOT_FOLDER_ID / UNCATEGORIZED_FOLDER_ID
   # env vars only if the folder IDs are not in that file
   ENVIRONMENT=production npm run terraform:init
   ENVIRONMENT=production npm run setup:share-drive-folders
   ```
   - **Note**: This is a bootstrap step, not a post-deploy step. Once shared, the grant persists across deployments and covers every function added later
   - Not required in CI/CD (manual setup only)
4. Test access via Drive check: `npm run test:e2e:check-drive`

**Permission model:**
- The scanned and category folders live on a **shared drive**; the sharing
  script grants the writer identity `writer`, the organizer identity
  `fileOrganizer`, and the CI account `fileOrganizer` (it trashes E2E artifacts)
- ✅ Can access: Explicitly shared folders and files
- ✅ Can perform (role `writer`): List, read, create folders, copy files
- ⚠️ Moving (re-parenting) and trashing items requires the `fileOrganizer`
  (Content Manager) role — `writer` can edit files but not move or trash
  them, and the attempt fails with a **non-transient 403** ("insufficient
  permissions for this file"; `files.delete` surfaces it as a misleading
  404 "File not found"). The classifier borrows the organizer identity because
  it moves files; every other Drive consumer borrows the writer identity.
- ❌ Cannot access: Unshared folders, other users' private content
- ❌ Cannot perform: Permanently delete files (`fileOrganizer` can only
  trash; `files.delete` needs the Manager role), modify permissions

### Supported Operations

Functions using Drive API can perform:
- List files with pagination (handles folders with hundreds of files)
- Search files by name and MIME type
- Read file metadata (name, size, modified time, MIME type)
- Download file content
- Create folders in shared areas
- Move files between shared folders (requires the `fileOrganizer` role — see
  the permission model above)
- Copy files within shared areas

### Manual Trigger Pattern

Trigger pipeline manually via PubSub:

```bash
# Get topic name from Terraform outputs
terraform output

# Publish trigger message
gcloud pubsub topics publish <TOPIC_NAME> --message='{"folderId":"FOLDER_ID"}'
```

## Git Workflow Rules

### Branch Management

**Branch naming conventions:**
- Features: `feature/description` or `feat/description`
- Bug fixes: `fix/description` or `bugfix/description`
- Documentation: `docs/description`
- Refactoring: `refactor/description`

**Branch rules:**
- ⛔ Never develop directly on master branch
- ✅ Always create feature/fix branches
- ✅ Base every new branch on the latest `origin/master` (`git fetch origin` first) — a local `master` ref can silently lag behind the remote and produce conflicting PRs
- ✅ Delete branches after merging
- ✅ Keep branches short-lived and focused

### Pre-Commit Requirements

Before every commit the working tree must pass the same gates CI enforces:
lint, a formatting check, and **coverage-gated** tests (`npm run test:coverage`,
not plain `npm test` — the threshold check is what CI and the pre-push hook
run). The `quality-gate` skill runs all three read-only and reports a per-check
verdict; run it (or the equivalent commands) and review the changed files
before staging.

### Commit Message Convention

Follow conventional commit format:

```
<type>: <description>

[optional body]
```

**Types:**
- `feat`: New feature
- `fix`: Bug fix
- `refactor`: Code refactoring without behavior change
- `test`: Adding or updating tests
- `docs`: Documentation changes
- `chore`: Maintenance tasks (dependencies, config)
- `ci`: CI/CD pipeline changes

**Examples:**
- `feat: add Vision API text extraction`
- `fix: handle pagination for large Drive folders`
- `refactor: extract common validation logic to shared library`
- `docs: update architecture diagram in README`

### Issue & PR Language

GitHub issue and PR titles and bodies are written in **English**, even when the
working conversation is in another language. The authoritative procedure (and
the detailed rationale) lives in the `create-issue` and `create-pr` skills —
follow those skills rather than running `gh issue create` / `gh pr create`
directly so the convention is applied consistently.

## Key Principles for AI Assistance

When working with this codebase:

1. **Follow existing patterns**: Match the style and structure of existing functions
2. **Use shared utilities**: Don't reimplement parsing, validation, or error handling
3. **Maintain type safety**: All code must pass TypeScript strict mode
4. **Test comprehensively**: Write tests for both success and error paths
5. **Document infrastructure**: Add comments to Terraform resources explaining their purpose
6. **Respect module boundaries**: Keep function code independent, use events for communication
7. **Follow least privilege**: Grant only necessary IAM permissions to service accounts
8. **Validate inputs**: Always validate CloudEvent data before processing
9. **Handle errors gracefully**: Use try-catch and shared error utilities
10. **Check coverage**: Ensure tests meet coverage thresholds before committing
11. **Keep test concerns out of production paths**: Express a test/production
    difference as per-environment configuration, never as a flag threaded
    through the pipeline (see Test-Support Code Policy)
12. **Keep private data out of public artifacts**: Describe incidents by shape,
    never by the maintainer's file names, folder names, IDs, or document
    content (see Private Data Policy)

## Maintaining This Document

**When to update CLAUDE.md:**

- ✅ **New architectural patterns**: When introducing new design patterns or code organization approaches
- ✅ **Workflow changes**: When development workflows or processes change significantly
- ✅ **Infrastructure patterns**: When adding new Terraform patterns or IAM strategies
- ✅ **Code patterns**: When establishing new shared utilities or testing approaches
- ✅ **CI/CD updates**: When pipeline stages or security model changes

**What NOT to update:**

- ❌ **Specific function names**: Use generic examples (e.g., `myFunction` instead of `driveScanner`)
- ❌ **Exact file paths**: Use patterns (e.g., `src/functions/*/index.ts`)
- ❌ **Line numbers**: Never reference specific line numbers
- ❌ **Exact resource names**: Use placeholders or naming conventions instead
- ❌ **Version-specific details**: Keep examples version-agnostic

**Maintenance principle:** Document patterns and workflows, not implementations. AI assistants should discover current implementations from code, not from documentation.

**Update trigger:** When you add a new function or change infrastructure, update the pattern sections only if the new code introduces a **new pattern** not already documented. If it follows existing patterns, no documentation update is needed.

## Maintaining Infrastructure Scripts

### GitHub Actions Service Account Permissions

**Critical:** When Terraform starts managing a new Google Cloud service, the
GitHub Actions service account needs matching IAM. Use the `add-ci-role` skill —
it determines the minimum required role, adds it to the `ROLES` array in
`scripts/setup-github-actions.sh`, updates the "Services currently configured"
list below, and applies the change with `npm run setup:github-actions` only on
explicit confirmation. Afterwards verify the Terraform plan workflow can reach
the new service and the Actions logs show no permission errors.

**Services currently configured:**
- IAM (service accounts and their IAM policies)
- Cloud Storage
- Cloud Functions
- Pub/Sub
- Cloud Scheduler
- Firestore/Datastore
- Cloud Logging (read-only, for E2E log assertions)

**Least privilege:** Only grant roles for services the Terraform configuration
actually manages. Compute Engine roles are intentionally NOT granted — there are
no compute resources, and those roles would let a leaked CI token create
arbitrary (e.g. crypto-mining) VMs and run up the bill. `setup-github-actions.sh`
also actively revokes deprecated `roles/compute.*` bindings on re-run.

**When to update:** Add new roles whenever Terraform configuration introduces resources from a new Google Cloud service that requires special permissions beyond the basic roles already granted.

## Quick Reference

**Find available npm scripts:** `cat package.json | grep "scripts" -A 30`

**Find Terraform resources:** `grep -r "resource \"google_" terraform/`

**Find function entry points:** `grep -r "export const" src/functions/*/index.ts`

**Check workspace configuration:** `npm ls --workspaces`

**View Terraform outputs:** `terraform -chdir=terraform output`

**Trigger manual test:** Check Terraform outputs for PubSub topic names, then use `gcloud pubsub topics publish`
