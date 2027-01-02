# Addresses from before the function module; keep until every environment has
# applied them, or Terraform replaces these resources instead of moving them.

moved {
  from = google_service_account.reclassification_sweeper
  to   = module.function.google_service_account.this
}

moved {
  from = google_project_iam_member.reclassification_sweeper_firestore
  to   = module.function.google_project_iam_member.project["roles/datastore.user"]
}

moved {
  from = google_pubsub_topic_iam_member.reclassification_sweeper_classifier_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["classifier"]
}

moved {
  from = google_storage_bucket_object.reclassification_sweeper_zip
  to   = module.function.google_storage_bucket_object.source
}

moved {
  from = google_cloudfunctions2_function.reclassification_sweeper
  to   = module.function.google_cloudfunctions2_function.this
}

moved {
  from = google_service_account_iam_member.reclassification_sweeper_drive_identity_token_creator
  to   = module.function.google_service_account_iam_member.drive_identity_token_creator[0]
}
