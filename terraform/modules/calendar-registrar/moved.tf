# Addresses from before the function module; keep until every environment has
# applied them, or Terraform replaces these resources instead of moving them.

moved {
  from = google_service_account.calendar_registrar
  to   = module.function.google_service_account.this
}

moved {
  from = google_project_iam_member.calendar_registrar_firestore
  to   = module.function.google_project_iam_member.project["roles/datastore.user"]
}

moved {
  from = google_project_iam_member.calendar_registrar_vertex_ai
  to   = module.function.google_project_iam_member.project["roles/aiplatform.user"]
}

moved {
  from = google_project_iam_member.calendar_registrar_service_usage
  to   = module.function.google_project_iam_member.project["roles/serviceusage.serviceUsageConsumer"]
}

moved {
  from = google_storage_bucket_iam_member.calendar_registrar_document_storage
  to   = module.function.google_storage_bucket_iam_member.bucket["document_storage"]
}

moved {
  from = google_pubsub_topic_iam_member.calendar_registrar_notification_publisher
  to   = module.function.google_pubsub_topic_iam_member.publisher["notification"]
}

moved {
  from = google_storage_bucket_object.calendar_registrar_zip
  to   = module.function.google_storage_bucket_object.source
}

moved {
  from = google_cloudfunctions2_function.calendar_registrar
  to   = module.function.google_cloudfunctions2_function.this
}
