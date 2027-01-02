# Addresses from before the function module; keep until every environment has
# applied them, or Terraform replaces these resources instead of moving them.

moved {
  from = google_service_account.reorganization_reporter
  to   = module.function.google_service_account.this
}

moved {
  from = google_project_iam_member.reorganization_reporter_firestore
  to   = module.function.google_project_iam_member.project["roles/datastore.user"]
}

moved {
  from = google_pubsub_topic_iam_member.reorganization_reporter_notification_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["notification"]
}

moved {
  from = google_storage_bucket_object.reorganization_reporter_zip
  to   = module.function.google_storage_bucket_object.source
}

moved {
  from = google_cloudfunctions2_function.reorganization_reporter
  to   = module.function.google_cloudfunctions2_function.this
}
