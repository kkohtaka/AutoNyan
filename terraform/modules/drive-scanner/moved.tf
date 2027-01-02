# Addresses from before the function module; keep until every environment has
# applied them, or Terraform replaces these resources instead of moving them.

moved {
  from = google_service_account.drive_scanner_sa
  to   = module.function.google_service_account.this
}

moved {
  from = google_pubsub_topic_iam_member.doc_process_trigger_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["doc_process"]
}

moved {
  from = google_pubsub_topic_iam_member.notification_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["notification"]
}

moved {
  from = google_project_iam_member.firestore_user
  to   = module.function.google_project_iam_member.project["roles/datastore.user"]
}

moved {
  from = google_storage_bucket_object.drive_scanner_zip
  to   = module.function.google_storage_bucket_object.source
}

moved {
  from = google_cloudfunctions2_function.drive_scanner
  to   = module.function.google_cloudfunctions2_function.this
}

moved {
  from = google_service_account_iam_member.drive_identity_token_creator
  to   = module.function.google_service_account_iam_member.drive_identity_token_creator[0]
}
