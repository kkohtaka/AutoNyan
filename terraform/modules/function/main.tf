# The shape every pipeline function shares: a runtime service account, its
# grants, the source archive and the function with its event trigger. What
# differs per function arrives as inputs; trigger topics, keys and secrets stay
# in the calling module.
resource "google_service_account" "this" {
  account_id   = var.service_account.account_id
  display_name = var.service_account.display_name
  description  = var.service_account.description
}

resource "google_project_iam_member" "project" {
  for_each = var.project_roles

  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.this.email}"
}

resource "google_storage_bucket_iam_member" "bucket" {
  for_each = var.bucket_roles

  bucket = each.value.bucket
  role   = each.value.role
  member = "serviceAccount:${google_service_account.this.email}"
}

resource "google_pubsub_topic_iam_member" "publisher" {
  for_each = var.publisher_topics

  project = var.project_id
  topic   = each.value
  role    = "roles/pubsub.publisher"
  member  = "serviceAccount:${google_service_account.this.email}"
}

# Drive access is borrowed from the environment Drive identity, never held by
# this account directly. Bound on the identity itself rather than project-wide
# so the function can mint tokens for that one account only.
resource "google_service_account_iam_member" "drive_identity_token_creator" {
  count = var.drive_identity == null ? 0 : 1

  service_account_id = var.drive_identity.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.this.email}"
}

resource "google_storage_bucket_object" "source" {
  name   = "${var.name}.zip"
  bucket = var.function_bucket_name
  source = "../dist/functions/${var.name}.zip"
}

resource "google_cloudfunctions2_function" "this" {
  name        = "${var.environment}-${var.name}"
  location    = var.region
  description = var.description

  build_config {
    runtime     = "nodejs24"
    entry_point = var.entry_point
    source {
      storage_source {
        bucket = var.function_bucket_name
        object = google_storage_bucket_object.source.name
        # A rebuilt archive changes only its generation, not its name; without
        # this the function would keep running the previous build.
        generation = google_storage_bucket_object.source.generation
      }
    }
  }

  service_config {
    max_instance_count = var.max_instance_count
    min_instance_count = 0
    available_memory   = var.available_memory
    available_cpu      = var.available_cpu
    timeout_seconds    = var.timeout_seconds
    environment_variables = merge(
      var.environment_variables,
      var.drive_identity == null ? {} : { DRIVE_IDENTITY_EMAIL = var.drive_identity.email },
    )
    service_account_email = google_service_account.this.email

    dynamic "secret_environment_variables" {
      for_each = var.secret_environment_variables
      content {
        key        = secret_environment_variables.key
        project_id = var.project_id
        secret     = secret_environment_variables.value
        version    = "latest"
      }
    }
  }

  event_trigger {
    trigger_region = var.trigger_region
    event_type     = var.trigger_bucket == null ? "google.cloud.pubsub.topic.v1.messagePublished" : "google.cloud.storage.object.v1.finalized"
    pubsub_topic   = var.trigger_topic_id
    retry_policy   = "RETRY_POLICY_RETRY"

    dynamic "event_filters" {
      for_each = var.trigger_bucket == null ? [] : [var.trigger_bucket]
      content {
        attribute = "bucket"
        value     = event_filters.value
      }
    }
  }

  # The function acts on its first event as soon as it is live, so its grants
  # must exist before it is deployed.
  depends_on = [
    google_project_iam_member.project,
    google_storage_bucket_iam_member.bucket,
    google_pubsub_topic_iam_member.publisher,
  ]
}
