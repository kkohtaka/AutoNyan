resource "google_pubsub_topic" "calendar_registration_trigger" {
  name = "${var.environment}-calendar-registration-trigger"
}

module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "calendar-registrar"
  description = "Extract events from documents in watched Drive folders and register them on Google Calendar (${var.environment})"
  entry_point = "calendarRegistrar"
  service_account = {
    account_id   = "${var.environment}-calendar-registrar"
    display_name = "Calendar Registrar Service Account (${var.environment})"
    description  = "Service account for calendar-registrar Cloud Function"
  }

  max_instance_count = 10
  available_memory   = "512Mi"
  # A monthly newsletter can hold dozens of events, each one an individual
  # Calendar insert, so this stage runs longer than the other AI stages.
  timeout_seconds = 540
  environment_variables = {
    PROJECT_ID              = var.project_id
    DOCUMENT_STORAGE_BUCKET = var.document_storage_bucket_name
    # The single place the category-to-calendar mapping is declared; upstream
    # stages stay unaware of calendars.
    CALENDAR_CATEGORY_CALENDARS                  = jsonencode(var.category_calendars)
    CALENDAR_TIME_ZONE                           = var.time_zone
    CALENDAR_DEFAULT_EVENT_DURATION_MINUTES      = var.default_event_duration_minutes
    CALENDAR_CLASSIFICATION_CONFIDENCE_THRESHOLD = var.classification_confidence_threshold
    VERTEX_AI_LOCATION                           = var.region
    FIRESTORE_DATABASE_ID                        = var.environment
    NOTIFICATION_TOPIC                           = var.notification_topic_name
  }

  trigger_topic_id = google_pubsub_topic.calendar_registration_trigger.id
  trigger_region   = var.region

  # serviceUsageConsumer: the Calendar API bills against this project, which
  # requires the caller to be allowed to consume the project's service quota.
  project_roles = [
    "roles/datastore.user",
    "roles/aiplatform.user",
    "roles/serviceusage.serviceUsageConsumer",
  ]
  # Gemini reads the stored source files for the layout the OCR text loses.
  bucket_roles = {
    document_storage = { bucket = var.document_storage_bucket_name, role = "roles/storage.objectViewer" }
  }
  publisher_topics = {
    notification = var.notification_topic_name
  }
}
