# Addresses from before the function module; keep until every environment has
# applied them, or Terraform replaces these resources instead of moving them.

moved {
  from = google_service_account.file_classifier
  to   = module.function.google_service_account.this
}

moved {
  from = google_project_iam_member.file_classifier_firestore_user
  to   = module.function.google_project_iam_member.project["roles/datastore.user"]
}

moved {
  from = google_project_iam_member.file_classifier_vertex_ai
  to   = module.function.google_project_iam_member.project["roles/aiplatform.user"]
}

moved {
  from = google_pubsub_topic_iam_member.file_classifier_calendar_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["calendar"]
}

moved {
  from = google_pubsub_topic_iam_member.file_classifier_notification_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["notification"]
}

moved {
  from = google_storage_bucket_object.file_classifier_zip
  to   = module.function.google_storage_bucket_object.source
}

moved {
  from = google_cloudfunctions2_function.file_classifier
  to   = module.function.google_cloudfunctions2_function.this
}

moved {
  from = google_service_account_iam_member.file_classifier_drive_identity_token_creator
  to   = module.function.google_service_account_iam_member.drive_identity_token_creator[0]
}
