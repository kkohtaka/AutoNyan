variable "project_id" {
  description = "Google Cloud project ID"
  type        = string
}

variable "environment" {
  description = "Deployment environment (staging or production)"
  type        = string
}

variable "region" {
  description = "Google Cloud region for function deployment"
  type        = string
}

variable "function_bucket_name" {
  description = "Name of the Cloud Storage bucket containing function source code"
  type        = string
}

variable "document_storage_bucket_name" {
  description = "Name of the bucket the function copies Drive documents into"
  type        = string
}

variable "notification_topic_name" {
  description = "Name of the PubSub topic for notification messages"
  type        = string
}

variable "drive_identity_service_account_name" {
  description = "Full resource name of the environment Drive identity this function impersonates for Drive API calls"
  type        = string
}

variable "drive_identity_service_account_email" {
  description = "Email of the environment Drive identity this function impersonates; exposed to the function as DRIVE_IDENTITY_EMAIL"
  type        = string
}
