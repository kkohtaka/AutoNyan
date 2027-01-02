resource "google_pubsub_topic" "doc_process_trigger" {
  name = "${var.environment}-doc-process-trigger"
}

module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "doc-processor"
  description = "Prepares documents for scanning by copying Google Drive files to Cloud Storage (${var.environment})"
  entry_point = "docProcessor"
  service_account = {
    account_id   = "${var.environment}-doc-processor-sa"
    display_name = "Document Processor Service Account (${var.environment})"
    description  = "Service account for Google Drive access and Cloud Storage operations"
  }

  max_instance_count = 100
  available_memory   = "512M"
  timeout_seconds    = 540
  environment_variables = {
    PROJECT_ID              = var.project_id
    DOCUMENT_STORAGE_BUCKET = var.document_storage_bucket_name
    NOTIFICATION_TOPIC      = var.notification_topic_name
  }

  trigger_topic_id = google_pubsub_topic.doc_process_trigger.id

  bucket_roles = {
    document_storage = { bucket = var.document_storage_bucket_name, role = "roles/storage.objectAdmin" }
  }
  publisher_topics = {
    notification = var.notification_topic_name
  }
  drive_identity = {
    name  = var.drive_identity_service_account_name
    email = var.drive_identity_service_account_email
  }
}
