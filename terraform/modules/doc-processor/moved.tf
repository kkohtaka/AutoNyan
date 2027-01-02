# Addresses from before the function module; keep until every environment has
# applied them, or Terraform replaces these resources instead of moving them.

moved {
  from = google_service_account.doc_processor_sa
  to   = module.function.google_service_account.this
}

moved {
  from = google_storage_bucket_iam_member.doc_processor_document_storage
  to   = module.function.google_storage_bucket_iam_member.bucket["document_storage"]
}

moved {
  from = google_pubsub_topic_iam_member.doc_processor_notification_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["notification"]
}

moved {
  from = google_service_account_iam_member.doc_processor_drive_identity_token_creator
  to   = module.function.google_service_account_iam_member.drive_identity_token_creator[0]
}

moved {
  from = google_storage_bucket_object.doc_processor_zip
  to   = module.function.google_storage_bucket_object.source
}

moved {
  from = google_cloudfunctions2_function.doc_processor
  to   = module.function.google_cloudfunctions2_function.this
}
