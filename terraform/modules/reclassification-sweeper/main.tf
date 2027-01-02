resource "google_pubsub_topic" "reclassification_sweep_trigger" {
  name = "${var.environment}-reclassification-sweep-trigger"
}

module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "reclassification-sweeper"
  description = "Re-submit documents to the classifier after the category folders, a naming rule, or the subfolders change (${var.environment})"
  entry_point = "reclassificationSweeper"
  service_account = {
    # Abbreviated because GCP caps account ids at 30 characters, which the full
    # function name exceeds once the environment prefix is added.
    account_id   = "${var.environment}-reclassify-sweeper"
    display_name = "Reclassification Sweeper Service Account (${var.environment})"
    description  = "Service account for reclassification-sweeper Cloud Function"
  }

  # Single instance on purpose: two sweeps running at once would both read
  # the same not-yet-updated fingerprints and republish every document twice.
  max_instance_count = 1
  available_memory   = "512Mi"
  timeout_seconds    = 540
  environment_variables = {
    PROJECT_ID              = var.project_id
    CATEGORY_ROOT_FOLDER_ID = var.category_root_folder_id
    UNCATEGORIZED_FOLDER_ID = var.uncategorized_folder_id
    ENVIRONMENT             = var.environment
    FIRESTORE_DATABASE_ID   = var.environment
    FILE_CLASSIFIER_TOPIC   = var.file_classifier_trigger_topic
  }

  trigger_topic_id = google_pubsub_topic.reclassification_sweep_trigger.id
  trigger_region   = var.region

  project_roles = ["roles/datastore.user"]
  publisher_topics = {
    classifier = var.file_classifier_trigger_topic
  }
  drive_identity = {
    name  = var.drive_identity_service_account_name
    email = var.drive_identity_service_account_email
  }
}
