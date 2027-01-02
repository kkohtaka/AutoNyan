output "service_account_email" {
  description = "Email of the calendar-registrar service account"
  value       = module.function.service_account_email
}

output "function_name" {
  description = "Name of the calendar-registrar function"
  value       = module.function.function_name
}

output "topic_name" {
  description = "Name of the calendar registration trigger PubSub topic"
  value       = google_pubsub_topic.calendar_registration_trigger.name
}
