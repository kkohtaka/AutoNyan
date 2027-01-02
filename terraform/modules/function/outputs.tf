output "service_account_email" {
  description = "Email of the function's runtime service account"
  value       = google_service_account.this.email
}

output "service_account_name" {
  description = "Full resource name of the function's runtime service account"
  value       = google_service_account.this.name
}

output "service_account_unique_id" {
  description = "Unique (OAuth2 client) ID of the function's runtime service account"
  value       = google_service_account.this.unique_id
}

output "function_name" {
  description = "Name of the deployed function"
  value       = google_cloudfunctions2_function.this.name
}

output "function_uri" {
  description = "URI of the deployed function's underlying service"
  value       = google_cloudfunctions2_function.this.service_config[0].uri
}
