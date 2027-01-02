# Addresses from before the function module; keep until every environment has
# applied them, or Terraform replaces these resources instead of moving them.

moved {
  from = google_service_account.text_firebase_writer
  to   = module.function.google_service_account.this
}

moved {
  from = google_project_iam_member.text_firebase_writer_firestore_user
  to   = module.function.google_project_iam_member.project["roles/datastore.user"]
}

moved {
  from = google_storage_bucket_iam_member.text_firebase_writer_vision_results
  to   = module.function.google_storage_bucket_iam_member.bucket["vision_results"]
}

moved {
  from = google_storage_bucket_iam_member.text_firebase_writer_document_storage
  to   = module.function.google_storage_bucket_iam_member.bucket["document_storage"]
}

moved {
  from = google_pubsub_topic_iam_member.text_firebase_writer_classifier_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["classifier"]
}

moved {
  from = google_pubsub_topic_iam_member.text_firebase_writer_notification_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["notification"]
}

moved {
  from = google_storage_bucket_object.text_firebase_writer_zip
  to   = module.function.google_storage_bucket_object.source
}

moved {
  from = google_cloudfunctions2_function.text_firebase_writer
  to   = module.function.google_cloudfunctions2_function.this
}
