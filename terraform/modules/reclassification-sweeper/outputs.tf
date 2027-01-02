output "service_account_email" {
  description = "Email of the reclassification-sweeper service account"
  value       = module.function.service_account_email
}

output "function_name" {
  description = "Name of the reclassification-sweeper function"
  value       = module.function.function_name
}

output "topic_name" {
  description = "Name of the re-classification sweep trigger PubSub topic"
  value       = google_pubsub_topic.reclassification_sweep_trigger.name
}

output "topic_id" {
  description = "ID of the re-classification sweep trigger PubSub topic"
  value       = google_pubsub_topic.reclassification_sweep_trigger.id
}
