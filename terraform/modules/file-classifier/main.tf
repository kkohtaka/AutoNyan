resource "google_pubsub_topic" "file_classification_trigger" {
  name = "${var.environment}-file-classification-trigger"
}

module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "file-classifier"
  description = "Classify documents using AI and move them to categorized folders in Google Drive (${var.environment})"
  entry_point = "fileClassifier"
  service_account = {
    account_id   = "${var.environment}-file-classifier"
    display_name = "File Classifier Service Account (${var.environment})"
    description  = "Service account for file-classifier Cloud Function"
  }

  max_instance_count = 10
  available_memory   = "512Mi"
  timeout_seconds    = 300
  environment_variables = {
    PROJECT_ID               = var.project_id
    CATEGORY_ROOT_FOLDER_ID  = var.category_root_folder_id
    UNCATEGORIZED_FOLDER_ID  = var.uncategorized_folder_id
    ENVIRONMENT              = var.environment
    VERTEX_AI_LOCATION       = var.region
    FIRESTORE_DATABASE_ID    = var.environment
    NOTIFICATION_TOPIC       = var.notification_topic_name
    CALENDAR_REGISTRAR_TOPIC = var.calendar_registrar_topic
  }

  trigger_topic_id = google_pubsub_topic.file_classification_trigger.id
  trigger_region   = var.region

  project_roles = ["roles/datastore.user", "roles/aiplatform.user"]
  publisher_topics = {
    calendar     = var.calendar_registrar_topic
    notification = var.notification_topic_name
  }
  drive_identity = {
    name  = var.drive_identity_service_account_name
    email = var.drive_identity_service_account_email
  }
}
