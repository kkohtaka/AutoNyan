# Addresses from before the function module; keep until every environment has
# applied them, or Terraform replaces these resources instead of moving them.

moved {
  from = google_service_account.notification_dispatcher
  to   = module.function.google_service_account.this
}

moved {
  from = google_project_iam_member.notification_dispatcher_service_usage
  to   = module.function.google_project_iam_member.project["roles/serviceusage.serviceUsageConsumer"]
}

moved {
  from = google_project_iam_member.notification_dispatcher_secret_accessor
  to   = module.function.google_project_iam_member.project["roles/secretmanager.secretAccessor"]
}

moved {
  from = google_storage_bucket_object.notification_dispatcher_zip
  to   = module.function.google_storage_bucket_object.source
}

moved {
  from = google_cloudfunctions2_function.notification_dispatcher
  to   = module.function.google_cloudfunctions2_function.this
}

moved {
  from = google_service_account_iam_member.notification_dispatcher_drive_identity_token_creator
  to   = module.function.google_service_account_iam_member.drive_identity_token_creator[0]
}
