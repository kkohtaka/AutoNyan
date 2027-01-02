output "service_account_email" {
  description = "Email of the file-classifier service account"
  value       = module.function.service_account_email
}

output "function_name" {
  description = "Name of the file-classifier function"
  value       = module.function.function_name
}

output "topic_name" {
  description = "Name of the file classification trigger PubSub topic"
  value       = google_pubsub_topic.file_classification_trigger.name
}
