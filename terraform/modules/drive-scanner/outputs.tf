output "service_account_email" {
  description = "Email of the drive scanner service account that needs Drive folder access"
  value       = module.function.service_account_email
}

output "function_name" {
  description = "Name of the deployed drive scanner function"
  value       = module.function.function_name
}

output "function_url" {
  description = "URL of the deployed drive scanner function"
  value       = module.function.function_uri
}

output "topic_name" {
  description = "Name of the drive scan trigger PubSub topic"
  value       = google_pubsub_topic.drive_scan_trigger.name
}

output "topic_id" {
  description = "Full resource ID of the drive scan trigger PubSub topic"
  value       = google_pubsub_topic.drive_scan_trigger.id
}