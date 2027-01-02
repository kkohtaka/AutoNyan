resource "google_pubsub_topic" "reorganization_report_trigger" {
  name = "${var.environment}-reorganization-report-trigger"
}

# Holds no Drive access: the folder a summary concerns travels on the
# notification, and the dispatcher resolves the recipients from it.
module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "reorganization-reporter"
  description = "Publish one summary notification per folder for each finished re-organization batch (${var.environment})"
  entry_point = "reorganizationReporter"
  service_account = {
    account_id   = "${var.environment}-reorg-reporter"
    display_name = "Reorganization Reporter Service Account (${var.environment})"
    description  = "Service account for reorganization-reporter Cloud Function"
  }

  # Single instance on purpose: two runs at once would both read the same
  # not-yet-marked outcomes and publish every summary twice.
  max_instance_count = 1
  available_memory   = "256Mi"
  timeout_seconds    = 300
  environment_variables = {
    PROJECT_ID            = var.project_id
    ENVIRONMENT           = var.environment
    FIRESTORE_DATABASE_ID = var.environment
    NOTIFICATION_TOPIC    = var.notification_topic_name
  }

  trigger_topic_id = google_pubsub_topic.reorganization_report_trigger.id
  trigger_region   = var.region

  project_roles = ["roles/datastore.user"]
  publisher_topics = {
    notification = var.notification_topic_name
  }
}
