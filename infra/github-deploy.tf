# --- GitHub Actions deploy role (OIDC) ----------------------------------------
# .github/workflows/deploy.yml assumes this role on every push to main. It builds
# the image and pushes :latest; App Runner (auto_deployments_enabled) redeploys.
#
# No long-lived AWS keys live in GitHub. GitHub signs a short-lived token that
# names the repo and branch; AWS trusts it only for sbcllp/vcfo_suite on main.
# The role can push to this ECR repo, read this App Runner service, and run the deploy's
# migration step: open the SSM tunnel on the NAT instance to the private RDS, read the
# RDS master secret, and take a manual snapshot named *-before-deploy-*. Nothing else.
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

# The migration step (scripts/deploy-migrate.ts through scripts/demo-prod.mjs) reaches RDS the
# way a person does from a laptop. The secret ARN is read with a data source, not from
# aws_db_instance.postgres, so a targeted apply of this role never plans the database.
data "aws_db_instance" "github_deploy_db" {
  db_instance_identifier = "${var.project}-db"
}

locals {
  github_deploy_account       = data.aws_caller_identity.current.account_id
  github_deploy_db_arn        = "arn:aws:rds:${var.region}:${local.github_deploy_account}:db:${var.project}-db"
  github_deploy_snapshot_arn  = "arn:aws:rds:${var.region}:${local.github_deploy_account}:snapshot:${var.project}-db-before-deploy-*"
  github_deploy_db_secret_arn = data.aws_db_instance.github_deploy_db.master_user_secret[0].secret_arn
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
  # Read-only: the workflow waits for the redeploy App Runner starts by itself, and the
  # migration step reads DEMO_DB_NAME from the service's environment.
  statement {
    actions = [
      "apprunner:DescribeService",
      "apprunner:ListOperations",
    ]
    resources = [local.github_deploy_apprunner_arn]
  }
  # ListServices and DescribeInstances (finding the NAT instance) cannot be narrowed by resource.
  statement {
    actions   = ["apprunner:ListServices", "ec2:DescribeInstances"]
    resources = ["*"]
  }

  # --- Migration step -------------------------------------------------------
  statement {
    actions   = ["rds:DescribeDBInstances"]
    resources = [local.github_deploy_db_arn]
  }
  # A snapshot before any migration, and the wait until it is available.
  statement {
    actions   = ["rds:CreateDBSnapshot"]
    resources = [local.github_deploy_db_arn, local.github_deploy_snapshot_arn]
  }
  statement {
    actions   = ["rds:DescribeDBSnapshots", "rds:AddTagsToResource"]
    resources = [local.github_deploy_snapshot_arn]
  }
  # The rotating RDS master password, read at connect time and never printed.
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [local.github_deploy_db_secret_arn]
  }
  # The port forward: only on the NAT instance (by its Name tag), only with the
  # port-forwarding document, and the role may end only its own sessions.
  statement {
    actions   = ["ssm:StartSession"]
    resources = ["arn:aws:ec2:${var.region}:${local.github_deploy_account}:instance/*"]
    condition {
      test     = "StringEquals"
      variable = "ssm:resourceTag/Name"
      values   = ["${var.project}-nat"]
    }
  }
  statement {
    actions   = ["ssm:StartSession"]
    resources = ["arn:aws:ssm:${var.region}::document/AWS-StartPortForwardingSessionToRemoteHost"]
  }
  statement {
    actions   = ["ssm:TerminateSession", "ssm:ResumeSession"]
    resources = ["arn:aws:ssm:${var.region}:${local.github_deploy_account}:session/vcfo-deploy-*"]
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
