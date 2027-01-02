output "service_account_email" {
  description = "Email of the text-firebase-writer service account"
  value       = module.function.service_account_email
}

output "function_name" {
  description = "Name of the text-firebase-writer function"
  value       = module.function.function_name
}