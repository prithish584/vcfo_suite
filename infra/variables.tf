variable "region" {
  default = "ap-south-1" # Mumbai — Indian data residency
}
variable "project" {
  default = "vcfo-suite"
}
variable "db_username" {
  default   = "vcfo"
  sensitive = true
}
# The DB password is generated (random_password) and stored in Secrets Manager
# as part of DATABASE_URL — never passed on the command line.

# SOC 2 finding #370: true hands the master password to RDS, which rotates it
# every 7 days, and the app reads it per connection. false keeps the old baked
# DATABASE_URL secret (no rotation). See database.tf and the cut-over order in
# infra/README.md before turning it on.
# M7: production runs with this on (the DATABASE_URL secret is deleted), so the
# default is now true. false is only for a fresh, throwaway stack.
variable "db_managed_password" {
  description = "Let RDS manage and rotate the master password (app reads DB_SECRET_ARN)."
  type        = bool
  default     = true # live since 30 Oct 2026; false would bring back DATABASE_URL
}

variable "credentials_key_enabled" {
  description = "Inject vcfo-suite/CREDENTIALS_ENCRYPTION_KEY into App Runner. Put the key value in the secret by hand first."
  type        = bool
  default     = false
}

# M7: AUTH_SECRET rotation without sign-outs. On: App Runner also injects
# AUTH_SECRET_PREVIOUS, and tokens signed with it still verify. Put the old
# AUTH_SECRET value into vcfo-suite/AUTH_SECRET_PREVIOUS by hand before the apply
# that turns this on. Turn it off again 30 days after the rotation.
variable "auth_secret_previous_enabled" {
  description = "Inject vcfo-suite/AUTH_SECRET_PREVIOUS (the secret before the last rotation) into App Runner."
  type        = bool
  default     = false
}

variable "alert_emails" {
  description = "Recipients for the AWS Budgets alerts ($10 / $25 thresholds)."
  type        = list(string)
}

variable "email_from" {
  description = "SES From header, e.g. \"VCFO Suite <noreply@example.com>\". Address must be on a verified SES identity."
  type        = string
}

variable "ses_identity" {
  description = "Domain or email address to verify in SES for var.email_from. Leave empty if the identity is already verified in this account/region."
  type        = string
  default     = ""
}

variable "site_url" {
  description = "Public HTTPS origin of the app (App Runner default URL or custom domain). Empty on the very first apply — the URL does not exist yet; set it and re-apply."
  type        = string
  default     = ""
}

variable "image_tag" {
  description = "ECR image tag App Runner deploys. With auto_deployments_enabled a new push to this tag redeploys."
  type        = string
  default     = "latest"
}

variable "app_cpu" {
  default = "1024" # 1 vCPU
}
variable "app_memory" {
  default = "2048" # 2 GB — Next.js server + docx generation headroom
}

variable "app_domain" {
  description = "Custom hostname for App Runner (e.g. vcfosuite.com). Empty = default awsapprunner.com URL only. Set site_url to https://<app_domain> only after the association is ACTIVE."
  type        = string
  default     = ""
}

# Microsoft Graph (lead → client Mail.Send from the lead's Outlook). All three
# must be set together; leave empty to deploy without the Outlook connect flow.
# Azure app "VCFO Suite Outlook": redirect https://<app_domain>/api/outlook/callback.
variable "azure_ad_client_id" {
  description = "Azure app registration Application (client) ID."
  type        = string
  default     = ""
}
variable "azure_ad_tenant_id" {
  description = "Azure Directory (tenant) ID, or \"common\" for multi-tenant."
  type        = string
  default     = ""
}
variable "azure_ad_client_secret" {
  description = "Azure client secret VALUE (not the secret ID). Stored in Secrets Manager; pass via TF_VAR_azure_ad_client_secret or the gitignored tfvars."
  type        = string
  default     = ""
  sensitive   = true
}

# Ask VCFO (in-app assistant). The Anthropic API key is NOT a Terraform
# variable: create the secret by hand (see README "Ask VCFO") so the key
# never enters Terraform state, then flip this on and apply.
variable "ask_vcfo_enabled" {
  description = "Turn on Ask VCFO in App Runner. Requires the Secrets Manager secret named by ask_vcfo_anthropic_secret_name to exist with the API key as its value."
  type        = bool
  default     = false
}
variable "ask_vcfo_features" {
  description = "Ask VCFO proposed features to turn on (any of C1, C2, C3, C4, C5, A1). Each sets ASK_VCFO_FEATURE_<ID>=true; only read when ask_vcfo_enabled is true."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for id in var.ask_vcfo_features : contains(["C1", "C2", "C3", "C4", "C5", "A1"], id)])
    error_message = "ask_vcfo_features entries must be one of C1, C2, C3, C4, C5, A1."
  }
}
variable "ask_vcfo_anthropic_secret_name" {
  description = "Name of the hand-created Secrets Manager secret holding the Anthropic API key (plain string value). Only looked up when ask_vcfo_llm_provider is anthropic."
  type        = string
  default     = "/vcfo/ask-vcfo/anthropic-api-key"
}

# Ask VCFO model provider and data residency (docs/specs/ask-vcfo/BEDROCK-INDIA.md).
# Production default: Amazon Bedrock in Mumbai with the India geographic
# inference profile, so prompts are processed only in ap-south-1 / ap-south-2.
variable "ask_vcfo_llm_provider" {
  description = "Ask VCFO model provider: bedrock (default, India residency) or anthropic (Anthropic API; prompts leave India and the API key secret must exist)."
  type        = string
  default     = "bedrock"

  validation {
    condition     = contains(["bedrock", "anthropic"], var.ask_vcfo_llm_provider)
    error_message = "ask_vcfo_llm_provider must be bedrock or anthropic."
  }
}
variable "ask_vcfo_data_residency" {
  description = "india (default): the app refuses any region other than ap-south-1/ap-south-2 and any model id without the in. prefix. none: no residency guard."
  type        = string
  default     = "india"

  validation {
    condition     = contains(["india", "none"], var.ask_vcfo_data_residency)
    error_message = "ask_vcfo_data_residency must be india or none."
  }
  validation {
    condition     = !(var.ask_vcfo_data_residency == "india" && var.ask_vcfo_llm_provider == "anthropic")
    error_message = "The Anthropic API has no India processing option: use ask_vcfo_llm_provider = \"bedrock\", or set ask_vcfo_data_residency = \"none\" knowingly."
  }
}
variable "ask_vcfo_bedrock_region" {
  description = "Region the app calls Bedrock in (ASK_VCFO_BEDROCK_REGION). The India profile is called from ap-south-1 or ap-south-2."
  type        = string
  default     = "ap-south-1"

  validation {
    condition     = var.ask_vcfo_data_residency != "india" || contains(["ap-south-1", "ap-south-2"], var.ask_vcfo_bedrock_region)
    error_message = "With india residency, ask_vcfo_bedrock_region must be ap-south-1 or ap-south-2."
  }
}
# Defaults from the AWS launch post of 29 September 2026 (Opus 5, Sonnet 5 and
# Haiku 4.5 on the India profile). CONFIRM both ids in the Mumbai console
# (Bedrock > Cross-region inference) before the first apply with Bedrock.
variable "ask_vcfo_bedrock_model_fast" {
  description = "India profile id for the guard, answer, document, extract, contextualizer and watch tiers (ASK_VCFO_BEDROCK_MODEL_FAST)."
  type        = string
  default     = "in.anthropic.claude-haiku-4-5-20251001-v1:0"

  validation {
    condition     = var.ask_vcfo_data_residency != "india" || startswith(var.ask_vcfo_bedrock_model_fast, "in.")
    error_message = "With india residency the model id must start with in. (global., apac., us. and plain anthropic. ids can leave India)."
  }
}
variable "ask_vcfo_bedrock_model_smart" {
  description = "India profile id for the agent tier (ASK_VCFO_BEDROCK_MODEL_SMART)."
  type        = string
  default     = "in.anthropic.claude-sonnet-5"

  validation {
    condition     = var.ask_vcfo_data_residency != "india" || startswith(var.ask_vcfo_bedrock_model_smart, "in.")
    error_message = "With india residency the model id must start with in. (global., apac., us. and plain anthropic. ids can leave India)."
  }
}
variable "ask_vcfo_bedrock_extra_models" {
  description = "Further India profile ids the app role may invoke (for example in.anthropic.claude-opus-5 for a per-tier override). Each must start with in."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for id in var.ask_vcfo_bedrock_extra_models : startswith(id, "in.")])
    error_message = "ask_vcfo_bedrock_extra_models entries must start with in."
  }
}

# People who may manage the vcfo secrets despite the Deny in database.tf. Exact
# user or role ARNs, no wildcards (the SOC 2 scanner rejects wildcards). Keep
# the Terraform user here, the SOC scanner user so it can read the policy, and
# the RDS service role so RDS can rotate the managed master password.
variable "secret_admin_arns" {
  description = "IAM user/role ARNs exempt from the deny-all policy on the vcfo secrets."
  type        = list(string)
  default = [
    "arn:aws:iam::600627321277:user/farhath_vcfo",
    "arn:aws:iam::600627321277:user/sandeep.gaja", # SOC 2 Prowler scanner
    # RDS writes each rotated master password into its own secret with this role.
    "arn:aws:iam::600627321277:role/aws-service-role/rds.amazonaws.com/AWSServiceRoleForRDS",
  ]
}


variable "db_private" {
  description = "Make RDS private: App Runner VPC connector + NAT instance (private-db.tf). Flip during a short window."
  type        = bool
  default     = true # live since 30 Oct 2026; false makes the database public again
}
