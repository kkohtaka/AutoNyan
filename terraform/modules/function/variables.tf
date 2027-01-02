variable "project_id" {
  description = "Google Cloud project ID"
  type        = string
}

variable "environment" {
  description = "Deployment environment (staging or production); prefixes the function name"
  type        = string
}

variable "region" {
  description = "Google Cloud region for function deployment"
  type        = string
}

variable "function_bucket_name" {
  description = "Name of the Cloud Storage bucket holding the function source archives"
  type        = string
}

variable "name" {
  description = "Function name without the environment prefix; also names the source archive under dist/functions"
  type        = string
}

variable "description" {
  description = "Description of the deployed function"
  type        = string
}

variable "entry_point" {
  description = "Exported handler name in the function's source"
  type        = string
}

variable "service_account" {
  description = "Runtime service account; account_id is given in full because the existing ids do not follow one convention and changing one replaces the account"
  type = object({
    account_id   = string
    display_name = string
    description  = string
  })
}

variable "max_instance_count" {
  description = "Maximum number of function instances"
  type        = number
}

variable "available_memory" {
  description = "Memory limit of each instance, as Cloud Functions spells it (for example 512M or 1Gi)"
  type        = string
}

variable "available_cpu" {
  description = "CPU of each instance; null leaves it derived from the memory"
  type        = string
  default     = null
}

variable "timeout_seconds" {
  description = "Function timeout in seconds"
  type        = number
}

variable "environment_variables" {
  description = "Environment variables of the function; DRIVE_IDENTITY_EMAIL is added from drive_identity"
  type        = map(string)
  default     = {}
}

variable "secret_environment_variables" {
  description = "Environment variables read from Secret Manager at their latest version, as variable name to secret id"
  type        = map(string)
  default     = {}
}

variable "trigger_topic_id" {
  description = "Full resource ID of the Pub/Sub topic that triggers the function; set exactly one of this and trigger_bucket"
  type        = string
  default     = null
}

variable "trigger_bucket" {
  description = "Bucket whose object finalization triggers the function; set exactly one of this and trigger_topic_id"
  type        = string
  default     = null

  validation {
    condition     = (var.trigger_bucket == null) != (var.trigger_topic_id == null)
    error_message = "Set exactly one of trigger_topic_id and trigger_bucket."
  }
}

variable "trigger_region" {
  description = "Region of the event trigger; null leaves it to the provider"
  type        = string
  default     = null
}

variable "project_roles" {
  description = "Roles granted to the service account on the project"
  type        = set(string)
  default     = []
}

variable "bucket_roles" {
  description = "Roles granted to the service account on buckets, keyed by a stable name used in the resource address"
  type = map(object({
    bucket = string
    role   = string
  }))
  default = {}
}

variable "publisher_topics" {
  description = "Names of the Pub/Sub topics the function publishes to, keyed by a stable name used in the resource address"
  type        = map(string)
  default     = {}
}

variable "drive_identity" {
  description = "Environment Drive identity the function impersonates (full resource name and email); null for a function that does not call the Drive API"
  type = object({
    name  = string
    email = string
  })
  default = null
}
