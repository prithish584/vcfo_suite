# Receivables approval (owner, 20 Nov 2026): the hourly clock. App Runner has no clock of its own and
# the Inngest crons never ran in production (no Inngest keys), so an AWS EventBridge rule calls
# POST https://vcfosuite.com/api/cron/receivables at :05 IST with the header x-cron-secret. The
# route prepares the roll-up and digest that are due (they wait for approval) and sends no email.
#
# Terraform makes the empty secret and lets the app read it; the value is put by hand so it never
# enters Terraform state, the same as the DoubleTick key:
#   terraform apply -target=aws_secretsmanager_secret.cron_secret
#   aws secretsmanager put-secret-value --secret-id vcfo-suite/CRON_SECRET --secret-string "$(openssl rand -hex 32)"
#   terraform apply
# The EventBridge side holds the same value, so it is made with the AWS CLI, not Terraform:
#   connection   vcfo-receivables-cron  (API key header x-cron-secret)
#   destination  vcfo-receivables-cron  POST https://vcfosuite.com/api/cron/receivables
#   role         vcfo-receivables-cron  (events:InvokeApiDestination on that destination)
#   rule         vcfo-receivables-cron  cron(35 * * * ? *)  = :05 IST every hour
# Production (20 Nov 2026): all four were made that way; see docs/context/notes/aws.md.

variable "cron_enabled" {
  description = "Inject vcfo-suite/CRON_SECRET into App Runner for the hourly receivables clock."
  type        = bool
  default     = false
}

resource "aws_secretsmanager_secret" "cron_secret" {
  count                   = var.cron_enabled ? 1 : 0
  name                    = "${var.project}/CRON_SECRET"
  recovery_window_in_days = 7
}

locals {
  cron_secrets = var.cron_enabled ? { CRON_SECRET = aws_secretsmanager_secret.cron_secret[0].arn } : {}
}

# Live browser reaper (LB-01, security review 10 Dec 2026). The kill switch, the idle limit and the
# hard stop must end open live sessions in production, but the Inngest reaper never runs there.
# This rule calls POST https://<app_domain>/api/cron/live-browser every five minutes with the same
# x-cron-secret header as the receivables clock. It reuses the connection vcfo-receivables-cron,
# which the AWS CLI made and which holds the secret, so the secret never enters Terraform state.
# Off by default. To switch it on (owner, after the route is deployed):
#   terraform plan  -var live_browser_reaper_cron_enabled=true
#   terraform apply -var live_browser_reaper_cron_enabled=true
# To stop it: set the variable back to false and apply, or
#   aws events disable-rule --name vcfo-live-browser-reaper

variable "live_browser_reaper_cron_enabled" {
  description = "Run the live browser reaper every five minutes through EventBridge (needs cron_enabled, app_domain and the vcfo-receivables-cron connection)."
  type        = bool
  default     = false
}

locals {
  live_browser_reaper_cron = var.live_browser_reaper_cron_enabled && var.cron_enabled && var.app_domain != ""
}

data "aws_cloudwatch_event_connection" "cron" {
  count = local.live_browser_reaper_cron ? 1 : 0
  name  = "vcfo-receivables-cron"
}

resource "aws_cloudwatch_event_api_destination" "live_browser_reaper" {
  count                            = local.live_browser_reaper_cron ? 1 : 0
  name                             = "vcfo-live-browser-reaper"
  description                      = "Live browser reaper: ends idle, over-time and kill-switched sessions."
  invocation_endpoint              = "https://${var.app_domain}/api/cron/live-browser"
  http_method                      = "POST"
  invocation_rate_limit_per_second = 1
  connection_arn                   = data.aws_cloudwatch_event_connection.cron[0].arn
}

resource "aws_iam_role" "live_browser_reaper_cron" {
  count = local.live_browser_reaper_cron ? 1 : 0
  name  = "vcfo-live-browser-reaper"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "events.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy" "live_browser_reaper_cron" {
  count = local.live_browser_reaper_cron ? 1 : 0
  name  = "invoke-api-destination"
  role  = aws_iam_role.live_browser_reaper_cron[0].id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "events:InvokeApiDestination", Resource = aws_cloudwatch_event_api_destination.live_browser_reaper[0].arn }]
  })
}

resource "aws_cloudwatch_event_rule" "live_browser_reaper" {
  count               = local.live_browser_reaper_cron ? 1 : 0
  name                = "vcfo-live-browser-reaper"
  description         = "Every five minutes: POST /api/cron/live-browser (LB-01)."
  schedule_expression = "rate(5 minutes)"
}

resource "aws_cloudwatch_event_target" "live_browser_reaper" {
  count    = local.live_browser_reaper_cron ? 1 : 0
  rule     = aws_cloudwatch_event_rule.live_browser_reaper[0].name
  arn      = aws_cloudwatch_event_api_destination.live_browser_reaper[0].arn
  role_arn = aws_iam_role.live_browser_reaper_cron[0].arn
}
