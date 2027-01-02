module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "text-vision-processor"
  description = "Process documents with Vision API for text extraction (${var.environment})"
  entry_point = "textVisionProcessor"
  service_account = {
    account_id   = "${var.environment}-text-vision-proc"
    display_name = "Text Vision Processor Service Account (${var.environment})"
    description  = "Service account for text-vision-processor Cloud Function"
  }

  max_instance_count = 10
  available_memory   = "1Gi"
  timeout_seconds    = 540
  environment_variables = {
    PROJECT_ID            = var.project_id
    VISION_RESULTS_BUCKET = var.vision_results_bucket_name
    NOTIFICATION_TOPIC    = var.notification_topic_name
  }

  trigger_bucket = var.document_storage_bucket_name
  trigger_region = var.region

  bucket_roles = {
    document_storage = { bucket = var.document_storage_bucket_name, role = "roles/storage.objectViewer" }
    vision_results   = { bucket = var.vision_results_bucket_name, role = "roles/storage.objectAdmin" }
  }
  publisher_topics = {
    notification = var.notification_topic_name
  }
}
