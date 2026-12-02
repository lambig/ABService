terraform {
  backend "local" {}
  required_version = ">= 1.17.2"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.22"
    }
  }
}

variable "name" {
  type = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,39}$", var.name))
    error_message = "Use a dedicated issuer name."
  }
}
variable "region" { type = string }
variable "trusted_launcher_role_arn" { type = string }
variable "key_parameter_name" {
  type = string
  validation {
    condition     = can(regex("^/[A-Za-z0-9_./-]+$", var.key_parameter_name))
    error_message = "Use the exact existing SecureString name, never a parent path."
  }
}
variable "app_id" { type = number }
variable "installation_id" { type = number }
variable "repository_id" { type = number }
variable "bundle_path" { type = string }
variable "enabled" {
  type    = bool
  default = false
}
variable "reserved_concurrency" {
  type    = number
  default = -1
  validation {
    condition     = var.reserved_concurrency == -1 || var.reserved_concurrency >= 1
    error_message = "Use -1 for the account pool, or a positive reservation supported by the account quota."
  }
}
variable "allow_git_purpose" {
  type    = bool
  default = false
}
variable "allow_workflow_purpose" {
  type    = bool
  default = false
}
variable "trial_ends_at" {
  description = "Optional fixed UTC deadline for Git issuance; existing tokens still require revocation."
  type        = string
  default     = null
  validation {
    condition     = var.trial_ends_at == null ? true : can(regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z$", var.trial_ends_at)) && can(timecmp(var.trial_ends_at, var.trial_ends_at))
    error_message = "Use an absolute UTC timestamp with milliseconds."
  }
}

provider "aws" { region = var.region }
data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}

locals {
  function_arn  = "arn:${data.aws_partition.current.partition}:lambda:${var.region}:${data.aws_caller_identity.current.account_id}:function:${var.name}"
  parameter_arn = "arn:${data.aws_partition.current.partition}:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter${var.key_parameter_name}"
  invocation_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "lambda:InvokeFunctionUrl", Resource = local.function_arn,
      Condition = { StringEquals = { "lambda:FunctionUrlAuthType" = "AWS_IAM" } } },
      { Effect = "Allow", Action = "lambda:InvokeFunction", Resource = local.function_arn,
      Condition = { Bool = { "lambda:InvokedViaFunctionUrl" = "true" } } }
    ]
  })
}

resource "aws_iam_policy" "caller_boundary" {
  name   = "${var.name}-caller-boundary"
  policy = local.invocation_policy
}
resource "aws_iam_role" "caller" {
  name                 = "${var.name}-caller"
  max_session_duration = 3600
  permissions_boundary = aws_iam_policy.caller_boundary.arn
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect = "Allow", Principal = { AWS = var.trusted_launcher_role_arn }, Action = "sts:AssumeRole"
  }] })
}
resource "aws_iam_role_policy" "caller" {
  name   = "invoke-fixed-url"
  role   = aws_iam_role.caller.id
  policy = local.invocation_policy
}
resource "aws_iam_role" "issuer" {
  name = "${var.name}-execution"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole"
  }] })
}
resource "aws_cloudwatch_log_group" "issuer" {
  name              = "/aws/lambda/${var.name}"
  retention_in_days = 30
}
resource "aws_iam_role_policy" "issuer" {
  name = "read-fixed-key-and-log"
  role = aws_iam_role.issuer.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = "ssm:GetParameter", Resource = local.parameter_arn },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.issuer.arn}:*" }
  ] })
}
resource "aws_lambda_function" "issuer" {
  function_name                  = var.name
  role                           = aws_iam_role.issuer.arn
  runtime                        = "nodejs24.x"
  handler                        = "issuer.handler"
  filename                       = var.bundle_path
  source_code_hash               = filebase64sha256(var.bundle_path)
  memory_size                    = 256
  timeout                        = 20
  reserved_concurrent_executions = var.enabled ? var.reserved_concurrency : 0
  environment {
    variables = {
      AUTH_MANIFEST = jsonencode({
        accountId    = data.aws_caller_identity.current.account_id, callerRoleId = aws_iam_role.caller.unique_id,
        appId        = var.app_id, installationId = var.installation_id, repositoryId = var.repository_id,
        keyParameter = var.key_parameter_name, purposes = concat(["pr"], var.allow_git_purpose ? ["git"] : [], var.allow_git_purpose && var.allow_workflow_purpose ? ["git-workflow"] : []),
        trialEndsAt  = var.trial_ends_at
      })
    }
  }
  depends_on = [aws_iam_role_policy.issuer]
}
resource "aws_lambda_function_url" "issuer" {
  function_name      = aws_lambda_function.issuer.function_name
  authorization_type = "AWS_IAM"
}
resource "aws_lambda_permission" "url" {
  statement_id           = "DedicatedCallerURL"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.issuer.function_name
  principal              = aws_iam_role.caller.arn
  function_url_auth_type = "AWS_IAM"
}
resource "aws_lambda_permission" "invoke" {
  statement_id             = "DedicatedCallerViaURL"
  action                   = "lambda:InvokeFunction"
  function_name            = aws_lambda_function.issuer.function_name
  principal                = aws_iam_role.caller.arn
  invoked_via_function_url = true
}
output "caller_role_arn" { value = aws_iam_role.caller.arn }
output "function_url" { value = aws_lambda_function_url.issuer.function_url }

# The private key is registered separately as Standard SecureString using aws/ssm.
# Do not put the value in Terraform variables, plans, state or a Lambda environment.
