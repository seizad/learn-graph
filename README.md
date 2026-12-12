# Learn Book

Type a topic and Learn Book writes you a short textbook about it. Pages are generated with OpenAI's `gpt-6-luna` the first time you open them. Highlighted terms open an explorer where you can ask questions or open the term as its own page. A Refine chat lets you reshape the table of contents.

This is the web version of the **Learn Book** design (Neon Noir design system). It has tablet and phone layouts.

## Architecture

```
Browser ──► CloudFront ──► S3                  (React SPA, web/)
                │
                └─ /api/* ──► Lambda Function URL (Node 22, api/)
                                 ├─ Cognito JWT check (user pool + managed login)
                                 ├─ DynamoDB      (books, pages, daily usage; one table)
                                 ├─ Secrets Manager: learn-graph/openai-api-key
                                 └─ OpenAI Responses API (gpt-6-luna, structured outputs)
```

Everything runs in a dedicated AWS member account, `learn-graph`, inside an OU named `LearnGraph` under your organization. It's all defined with AWS CDK in `infra/`.

| Path | What it holds |
| --- | --- |
| `web/` | React + Vite app: Library, Contents with Refine chat, Reader with keyword explorer |
| `api/` | Lambda handler, prompts and JSON schemas, DynamoDB store, local dev server, tests |
| `infra/` | CDK stacks (`LearnGraph` app, `LearnGraphGithub` OIDC deploy role) and `scripts/setup-account.sh` |

### What gets generated

| Action | Model call |
| --- | --- |
| Create book | Table of contents: 5–8 chapters, 2–4 sections each |
| Open a section or explored term | 300–500 words, plus 4–8 key terms, each with a definition and suggested questions |
| Ask a question about a term | A short answer, saved on the page |
| Refine | The model returns the full new contents. The server shows the diff (+ / − / ~) and keeps your progress and explored pages on sections that stay |

Each user can make `DAILY_GENERATION_LIMIT` model calls per day (default 300). Set it in `infra/cdk.json`.

## Deploy (first time)

You need Node 22, the AWS CLI, and credentials for your **management** account.

```bash
ACCOUNT_EMAIL=you+learn-graph@example.com BUDGET_EMAIL=you@example.com ./infra/scripts/setup-account.sh
```

The script creates the OU and the account, assumes `OrganizationAccountAccessRole`, bootstraps CDK, and deploys. When it finishes it prints the site URL.

Then add your OpenAI key. Store the raw key as the secret value:

```bash
aws secretsmanager put-secret-value --secret-id learn-graph/openai-api-key --secret-string 'sk-...'
```

Run that command in the `learn-graph` account. You can also open the console, switch role into the account, and go to Secrets Manager → `learn-graph/openai-api-key` → Edit.

### Automatic deploys

`.github/workflows/deploy.yml` tests and builds every push and PR. If the repository variable `AWS_DEPLOY_ROLE_ARN` is set, it also deploys `main`; the setup script prints the value. The workflow signs in to AWS through GitHub OIDC, so no AWS keys are stored in GitHub.

### Settings

| Setting | Where |
| --- | --- |
| Model | `openAiModel` in `infra/cdk.json`, or `OPENAI_MODEL` at deploy time |
| Daily limit per user | `dailyGenerationLimit` in `infra/cdk.json` |
| Cost alert | `BUDGET_EMAIL`, plus `MONTHLY_BUDGET_USD` (default 50) |
| Region | `AWS_REGION` (default `us-east-1`) |

## Local development

```bash
npm install
MOCK_LLM=1 npm run dev:api        # or OPENAI_API_KEY=sk-... npm run dev:api
npm run dev:web                    # http://localhost:5173
```

Locally, sign-in is skipped and data is saved to `api/.dev-data/db.json`. With `MOCK_LLM=1` the app uses canned content, so you can work on the UI without a key.

```bash
npm test          # API unit and flow tests (mock model)
npm run build     # type-check everything and build the web app
```
