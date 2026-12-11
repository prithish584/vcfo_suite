# --- GitHub Actions deploy role (OIDC) ----------------------------------------
# .github/workflows/deploy.yml assumes this role on every push to main. It builds
# the image and pushes :latest; App Runner (auto_deployments_enabled) redeploys.
#
# No long-lived AWS keys live in GitHub. GitHub signs a short-lived token that
# names the repo and branch; AWS trusts it only for sbcllp/vcfo_suite on main.
# The role can push to this ECR repo and read this App Runner service. Nothing else.
#
# The GitHub OIDC provider already exists in the account (created outside this
# stack), so it is read, not managed, here.

variable "github_repo" {
  description = "owner/name of the GitHub repo allowed to deploy"
  type        = string
  default     = "sbcllp/vcfo_suite"
}

# The repo uses GitHub's immutable OIDC subject (owner and repo carry their numeric ids),
# so the token's `sub` is "repo:sbcllp@<owner id>/vcfo_suite@<repo id>:ref:...".
# See `gh api repos/sbcllp/vcfo_suite/actions/oidc/customization/sub`.
variable "github_repo_immutable" {
  description = "owner@id/name@id form of the repo, as it appears in the immutable OIDC subject"
  type        = string
  default     = "sbcllp@334908348/vcfo_suite@1327496494"
}

# ARNs are built from names, not resource references. A reference would pull
# aws_apprunner_service.app into a targeted apply of this role, and its live env
# vars drift from this stack (some are set by hand on App Runner).
locals {
  github_deploy_ecr_arn       = "arn:aws:ecr:${var.region}:${data.aws_caller_identity.current.account_id}:repository/${var.project}"
  github_deploy_apprunner_arn = "arn:aws:apprunner:${var.region}:${data.aws_caller_identity.current.account_id}:service/${var.project}/*"
}

data "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
}

data "aws_iam_policy_document" "github_deploy_assume" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [data.aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    # Only the main branch of this one repo. Other branches, forks and PRs are refused.
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values = [
        "repo:${var.github_repo_immutable}:ref:refs/heads/main",
        "repo:${var.github_repo}:ref:refs/heads/main",
      ]
    }
  }
}

resource "aws_iam_role" "github_deploy" {
  name                 = "${var.project}-github-deploy"
  assume_role_policy   = data.aws_iam_policy_document.github_deploy_assume.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "github_deploy" {
  # ECR login token is account-wide by design; it grants nothing by itself.
  statement {
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }
  statement {
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:BatchGetImage",
      "ecr:DescribeImages",
      "ecr:GetDownloadUrlForLayer",
      "ecr:InitiateLayerUpload",
      "ecr:UploadLayerPart",
      "ecr:CompleteLayerUpload",
      "ecr:PutImage",
    ]
    resources = [local.github_deploy_ecr_arn]
  }
  # Read-only: the workflow waits for the redeploy App Runner starts by itself.
  statement {
    actions = [
      "apprunner:DescribeService",
      "apprunner:ListOperations",
    ]
    resources = [local.github_deploy_apprunner_arn]
  }
}

resource "aws_iam_role_policy" "github_deploy" {
  name   = "deploy"
  role   = aws_iam_role.github_deploy.id
  policy = data.aws_iam_policy_document.github_deploy.json
}

output "github_deploy_role_arn" {
  value = aws_iam_role.github_deploy.arn
}
