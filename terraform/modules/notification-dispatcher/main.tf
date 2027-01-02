# Generate a service account key used for Gmail Domain-Wide Delegation
resource "google_service_account_key" "notification_dispatcher_key" {
  service_account_id = module.function.service_account_name
}

# Store the service account key JSON in Secret Manager for secure runtime access
resource "google_secret_manager_secret" "notification_sa_key" {
  secret_id = "${var.environment}-notification-sa-key"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "notification_sa_key" {
  secret      = google_secret_manager_secret.notification_sa_key.id
  secret_data = base64decode(google_service_account_key.notification_dispatcher_key.private_key)
}

resource "google_pubsub_topic" "notification_trigger" {
  name = "${var.environment}-notification-trigger"
}

module "function" {
  source = "../function"

  project_id           = var.project_id
  environment          = var.environment
  region               = var.region
  function_bucket_name = var.function_bucket_name

  name        = "notification-dispatcher"
  description = "Dispatch email notifications on document processing success and failure (${var.environment})"
  entry_point = "notificationDispatcher"
  service_account = {
    account_id   = "${var.environment}-notif-dispatcher"
    display_name = "Notification Dispatcher Service Account (${var.environment})"
    description  = "Service account for notification-dispatcher Cloud Function"
  }

  max_instance_count = 5
  available_memory   = "256Mi"
  timeout_seconds    = 60
  environment_variables = {
    PROJECT_ID              = var.project_id
    ENVIRONMENT             = var.environment
    NOTIFICATION_FROM_EMAIL = var.notification_from_email
    EMAIL_SUBJECT_PREFIX    = var.email_subject_prefix
  }
  secret_environment_variables = {
    # The secret id is read off the version, not the secret, so that the
    # function is deployed only once the key is stored: a depends_on on the
    # module would cycle through the account the key belongs to.
    NOTIFICATION_SA_KEY = element(split("/", google_secret_manager_secret_version.notification_sa_key.secret), 3)
  }

  trigger_topic_id = google_pubsub_topic.notification_trigger.id
  trigger_region   = var.region

  # secretAccessor reads the key above; serviceUsageConsumer stays until it is
  # settled whether the Gmail call made with this account needs it (#622).
  project_roles = [
    "roles/serviceusage.serviceUsageConsumer",
    "roles/secretmanager.secretAccessor",
  ]
  drive_identity = {
    name  = var.drive_identity_service_account_name
    email = var.drive_identity_service_account_email
  }
}
