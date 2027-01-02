output "service_account_email" {
  description = "Email of the text-vision-processor service account"
  value       = module.function.service_account_email
}

output "function_name" {
  description = "Name of the text-vision-processor function"
  value       = module.function.function_name
}
