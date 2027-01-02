module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "text-firebase-writer"
  description = "Store Vision API text extraction results to Firestore (${var.environment})"
  entry_point = "textFirebaseWriter"
  service_account = {
    account_id   = "${var.environment}-text-fb-writer"
    display_name = "Text Firebase Writer Service Account (${var.environment})"
    description  = "Service account for text-firebase-writer Cloud Function"
  }

  max_instance_count = 10
  # Cloud Run bounds memory by CPU, and an update keeps the CPU derived when
  # the function was created, so a memory change must set the CPU with it.
  available_memory = "1Gi"
  available_cpu    = "1"
  timeout_seconds  = 300
  environment_variables = {
    PROJECT_ID              = var.project_id
    DOCUMENT_STORAGE_BUCKET = var.document_storage_bucket_name
    FILE_CLASSIFIER_TOPIC   = var.file_classifier_trigger_topic
    FIRESTORE_DATABASE_ID   = var.environment
    NOTIFICATION_TOPIC      = var.notification_topic_name
  }

  trigger_bucket = var.vision_results_bucket_name
  trigger_region = var.region

  project_roles = ["roles/datastore.user"]
  bucket_roles = {
    vision_results   = { bucket = var.vision_results_bucket_name, role = "roles/storage.objectViewer" }
    document_storage = { bucket = var.document_storage_bucket_name, role = "roles/storage.objectViewer" }
  }
  publisher_topics = {
    classifier   = var.file_classifier_trigger_topic
    notification = var.notification_topic_name
  }
}
