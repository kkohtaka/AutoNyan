resource "google_pubsub_topic" "drive_scan_trigger" {
  name = "${var.environment}-drive-scan-trigger"
}

module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "drive-scanner"
  description = "Automated Google Drive scanner that discovers documents and queues them for classification processing (${var.environment})"
  entry_point = "driveScanner"
  service_account = {
    account_id   = "${var.environment}-drive-scanner-sa"
    display_name = "Drive File Manager Service Account (${var.environment})"
    description  = "Service account for Google Drive access via folder sharing and PubSub publishing"
  }

  max_instance_count = 10
  available_memory   = "512M"
  timeout_seconds    = 300
  # FIRESTORE_DATABASE_ID matches the environment-specific named database
  # (google_firestore_database.default.name) where scanned files are recorded.
  environment_variables = {
    DOC_PROCESS_TRIGGER_TOPIC = var.doc_process_trigger_topic_name
    PROJECT_ID                = var.project_id
    ENVIRONMENT               = var.environment
    FIRESTORE_DATABASE_ID     = var.environment
    NOTIFICATION_TOPIC        = var.notification_topic_name
  }

  trigger_topic_id = google_pubsub_topic.drive_scan_trigger.id

  # datastore.user records which files were already published (scanned_files)
  # so later scans skip them, without database administration.
  project_roles = ["roles/datastore.user"]
  publisher_topics = {
    doc_process  = var.doc_process_trigger_topic_name
    notification = var.notification_topic_name
  }
  drive_identity = {
    name  = var.drive_identity_service_account_name
    email = var.drive_identity_service_account_email
  }
}
