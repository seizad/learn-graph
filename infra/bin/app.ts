import { App, Tags } from "aws-cdk-lib";
import { LearnGraphStack } from "../lib/app-stack";
import { GithubDeployStack } from "../lib/github-stack";

const app = new App();
const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION || "us-east-1",
};
const ctx = (k: string) => app.node.tryGetContext(k) as string | undefined;

new LearnGraphStack(app, "LearnGraph", {
  env,
  description: "Learn Book: website, API, auth and data",
  openAiModel: process.env.OPENAI_MODEL || ctx("openAiModel") || "gpt-6-luna",
  dailyGenerationLimit: ctx("dailyGenerationLimit") || "300",
  budgetEmail: process.env.BUDGET_EMAIL || ctx("budgetEmail"),
  monthlyBudgetUsd: Number(process.env.MONTHLY_BUDGET_USD || ctx("monthlyBudgetUsd") || 50),
});

new GithubDeployStack(app, "LearnGraphGithub", {
  env,
  description: "Learn Book: GitHub Actions deploy role (OIDC)",
  githubRepo: ctx("githubRepo") || "seizad/learn-graph",
});

Tags.of(app).add("project", "learn-graph");
