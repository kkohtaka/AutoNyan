# Service account for text-firebase-writer function
resource "google_service_account" "text_firebase_writer" {
  account_id   = "${var.environment}-text-fb-writer"
  display_name = "Text Firebase Writer Service Account (${var.environment})"
  description  = "Service account for text-firebase-writer Cloud Function"
}

# Read and write Firestore documents; datastore.user covers every document
# read and write the function makes, without database administration.
resource "google_project_iam_member" "text_firebase_writer_firestore_user" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.text_firebase_writer.email}"
}

# IAM binding for Cloud Storage access (read from vision results, read metadata from document storage)
resource "google_storage_bucket_iam_member" "text_firebase_writer_vision_results" {
  bucket = var.vision_results_bucket_name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.text_firebase_writer.email}"
}

resource "google_storage_bucket_iam_member" "text_firebase_writer_document_storage" {
  bucket = var.document_storage_bucket_name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.text_firebase_writer.email}"
}

# Trigger classification of each stored document
resource "google_pubsub_topic_iam_member" "text_firebase_writer_classifier_publisher" {
  project = var.project_id
  topic   = var.file_classifier_trigger_topic
  role    = "roles/pubsub.publisher"
  member  = "serviceAccount:${google_service_account.text_firebase_writer.email}"
}

# Publish failure notifications
resource "google_pubsub_topic_iam_member" "text_firebase_writer_notification_publisher" {
  project = var.project_id
  topic   = var.notification_topic_name
  role    = "roles/pubsub.publisher"
  member  = "serviceAccount:${google_service_account.text_firebase_writer.email}"
}

# Source code archive for the function
resource "google_storage_bucket_object" "text_firebase_writer_zip" {
  name   = "text-firebase-writer.zip"
  bucket = var.function_bucket_name
  source = "../dist/functions/text-firebase-writer.zip"
}

# Cloud Function for storing Vision API results to Firebase
resource "google_cloudfunctions2_function" "text_firebase_writer" {
  name        = "${var.environment}-text-firebase-writer"
  location    = var.region
  description = "Store Vision API text extraction results to Firestore (${var.environment})"

  build_config {
    runtime     = "nodejs24"
    entry_point = "textFirebaseWriter"
    source {
      storage_source {
        bucket     = var.function_bucket_name
        object     = google_storage_bucket_object.text_firebase_writer_zip.name
        generation = google_storage_bucket_object.text_firebase_writer_zip.generation
      }
    }
  }

  service_config {
    max_instance_count = 10
    min_instance_count = 0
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
    service_account_email = google_service_account.text_firebase_writer.email
  }

  event_trigger {
    trigger_region = var.region
    event_type     = "google.cloud.storage.object.v1.finalized"
    retry_policy   = "RETRY_POLICY_RETRY"
    event_filters {
      attribute = "bucket"
      value     = var.vision_results_bucket_name
    }
  }
}
