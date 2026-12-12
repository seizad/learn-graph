#!/usr/bin/env bash
# One-time setup. Run with credentials for your AWS Organizations MANAGEMENT account
# (e.g. `aws sso login --profile main` then `AWS_PROFILE=main ./infra/scripts/setup-account.sh`).
#
# It:
#   1. creates (or finds) the organizational unit "LearnGraph" under the org root,
#   2. creates (or finds) a dedicated member account "learn-graph" inside it,
#   3. assumes OrganizationAccountAccessRole in that account,
#   4. bootstraps CDK there, and
#   5. deploys the app stack plus the GitHub Actions deploy role.
#
# Required env:
#   ACCOUNT_EMAIL   unique email for the new account's root user (e.g. you+learn-graph@gmail.com)
# Optional env:
#   AWS_REGION      default us-east-1
#   BUDGET_EMAIL    get a cost alert email at 80% / 100% of MONTHLY_BUDGET_USD (default 50)
set -euo pipefail

: "${ACCOUNT_EMAIL:?Set ACCOUNT_EMAIL to a unique email for the new account}"
ACCOUNT_NAME="${ACCOUNT_NAME:-learn-graph}"
OU_NAME="${OU_NAME:-LearnGraph}"
REGION="${AWS_REGION:-us-east-1}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"

echo "==> Management account: $(aws sts get-caller-identity --query Account --output text)"

if ! aws organizations describe-organization >/dev/null 2>&1; then
  echo "This account is not in an AWS Organization yet."
  echo "Create one first (it becomes the management account):"
  echo "  aws organizations create-organization --feature-set ALL"
  exit 1
fi

ROOT_ID=$(aws organizations list-roots --query 'Roots[0].Id' --output text)

OU_ID=$(aws organizations list-organizational-units-for-parent --parent-id "$ROOT_ID" \
  --query "OrganizationalUnits[?Name=='$OU_NAME'].Id | [0]" --output text)
if [[ "$OU_ID" == "None" || -z "$OU_ID" ]]; then
  echo "==> Creating organizational unit $OU_NAME"
  OU_ID=$(aws organizations create-organizational-unit --parent-id "$ROOT_ID" --name "$OU_NAME" \
    --query 'OrganizationalUnit.Id' --output text)
fi
echo "    OU: $OU_ID"

ACCOUNT_ID=$(aws organizations list-accounts \
  --query "Accounts[?Name=='$ACCOUNT_NAME' && Status=='ACTIVE'].Id | [0]" --output text)
if [[ "$ACCOUNT_ID" == "None" || -z "$ACCOUNT_ID" ]]; then
  echo "==> Creating account $ACCOUNT_NAME ($ACCOUNT_EMAIL). This takes a few minutes."
  REQ=$(aws organizations create-account --email "$ACCOUNT_EMAIL" --account-name "$ACCOUNT_NAME" \
    --role-name OrganizationAccountAccessRole --iam-user-access-to-billing ALLOW \
    --tags Key=project,Value=learn-graph \
    --query 'CreateAccountStatus.Id' --output text)
  while true; do
    read -r STATE ACCOUNT_ID REASON < <(aws organizations describe-create-account-status \
      --create-account-request-id "$REQ" \
      --query 'CreateAccountStatus.[State,AccountId,FailureReason]' --output text)
    [[ "$STATE" == "SUCCEEDED" ]] && break
    [[ "$STATE" == "FAILED" ]] && { echo "Account creation failed: $REASON"; exit 1; }
    sleep 15
  done
fi
echo "    Account: $ACCOUNT_ID"

PARENT=$(aws organizations list-parents --child-id "$ACCOUNT_ID" --query 'Parents[0].Id' --output text)
if [[ "$PARENT" != "$OU_ID" ]]; then
  echo "==> Moving account into $OU_NAME"
  aws organizations move-account --account-id "$ACCOUNT_ID" --source-parent-id "$PARENT" --destination-parent-id "$OU_ID"
fi

echo "==> Assuming OrganizationAccountAccessRole in $ACCOUNT_ID"
for i in 1 2 3 4 5 6 7 8; do
  if CREDS=$(aws sts assume-role --role-arn "arn:aws:iam::$ACCOUNT_ID:role/OrganizationAccountAccessRole" \
      --role-session-name learn-graph-setup --query 'Credentials.[AccessKeyId,SecretAccessKey,SessionToken]' --output text 2>/dev/null); then
    break
  fi
  echo "    role not ready yet, retrying in 15s"; sleep 15
done
read -r AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN <<<"$CREDS"
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
unset AWS_PROFILE
export AWS_REGION="$REGION" CDK_DEFAULT_ACCOUNT="$ACCOUNT_ID" CDK_DEFAULT_REGION="$REGION"

cd "$REPO_ROOT"
echo "==> Installing and building"
npm ci
npm run build -w web

cd infra
echo "==> Bootstrapping CDK in $ACCOUNT_ID/$REGION"
npx cdk bootstrap "aws://$ACCOUNT_ID/$REGION"

echo "==> Deploying"
npx cdk deploy LearnGraphGithub LearnGraph --require-approval never --outputs-file cdk-outputs.json

ROLE_ARN=$(node -e "console.log(require('./cdk-outputs.json').LearnGraphGithub.DeployRoleArn)")
SITE=$(node -e "console.log(require('./cdk-outputs.json').LearnGraph.SiteUrl)")

cat <<EOF

Done.

  Account:     $ACCOUNT_ID ($ACCOUNT_NAME, OU $OU_NAME)
  Site:        $SITE

Next steps:
  1. Put your OpenAI key in the secret (raw key as the value):
       aws secretsmanager put-secret-value --region $REGION \\
         --secret-id learn-graph/openai-api-key --secret-string 'sk-...'
     (or in the console: Secrets Manager → learn-graph/openai-api-key → Retrieve secret value → Edit)
  2. For automatic deploys on push to main, add these GitHub repository variables
     (Settings → Secrets and variables → Actions → Variables):
       AWS_DEPLOY_ROLE_ARN = $ROLE_ARN
       AWS_REGION          = $REGION
EOF
