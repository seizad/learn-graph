import * as path from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from "aws-cdk-lib";
import { Construct } from "constructs";
import * as budgets from "aws-cdk-lib/aws-budgets";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";

const root = path.join(__dirname, "..", "..");

export interface AppStackProps extends StackProps {
  openAiModel: string;
  dailyGenerationLimit: string;
  /** Optional: email for a monthly cost alert. */
  budgetEmail?: string;
  monthlyBudgetUsd?: number;
}

export class LearnGraphStack extends Stack {
  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);

    // ---- Secrets: you set the value after the first deploy (see README). ----
    const openAiSecret = new secretsmanager.Secret(this, "OpenAiApiKey", {
      secretName: "learn-graph/openai-api-key",
      description: "OpenAI API key for Learn Book. Put the raw sk-... key as the secret value.",
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // ---- Data ----
    const table = new dynamodb.Table(this, "Table", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // ---- Auth ----
    const userPool = new cognito.UserPool(this, "Users", {
      userPoolName: "learn-graph-users",
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: { minLength: 10, requireSymbols: false },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const domain = userPool.addDomain("Domain", {
      cognitoDomain: { domainPrefix: `learn-graph-${this.account}` },
    });

    // ---- API (one Lambda behind a Function URL, served via CloudFront at /api/*) ----
    const api = new NodejsFunction(this, "Api", {
      entry: path.join(root, "api", "src", "handler.ts"),
      handler: "handler",
      projectRoot: root,
      depsLockFilePath: path.join(root, "package-lock.json"),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      // CloudFront waits at most 60s for the origin; give the function a little more.
      timeout: Duration.seconds(75),
      logGroup: new logs.LogGroup(this, "ApiLogs", { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY }),
      bundling: { format: OutputFormat.CJS, minify: true, sourceMap: true, target: "node22" },
      environment: {
        NODE_OPTIONS: "--enable-source-maps",
        TABLE_NAME: table.tableName,
        USER_POOL_ID: userPool.userPoolId,
        OPENAI_SECRET_ID: openAiSecret.secretName,
        OPENAI_MODEL: props.openAiModel,
        DAILY_GENERATION_LIMIT: props.dailyGenerationLimit,
      },
    });
    table.grantReadWriteData(api);
    openAiSecret.grantRead(api);
    // Requests are authenticated in the function by verifying the Cognito access token.
    const apiUrl = api.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.NONE });

    // ---- Website ----
    const site = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // SPA routing: any path without a file extension serves index.html (API paths untouched).
    const spaRewrite = new cloudfront.Function(this, "SpaRewrite", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(
        `function handler(event){var r=event.request;if(!/\\.[a-zA-Z0-9]+$/.test(r.uri)){r.uri='/index.html';}return r;}`,
      ),
    });

    const securityHeaders = new cloudfront.ResponseHeadersPolicy(this, "SecurityHeaders", {
      securityHeadersBehavior: {
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, override: true },
        strictTransportSecurity: { accessControlMaxAge: Duration.days(365), includeSubdomains: true, override: true },
      },
    });

    const distribution = new cloudfront.Distribution(this, "Cdn", {
      comment: "Learn Book",
      defaultRootObject: "index.html",
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(site),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: securityHeaders,
        functionAssociations: [{ function: spaRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        "/api/*": {
          origin: new origins.FunctionUrlOrigin(apiUrl, { readTimeout: Duration.seconds(60) }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: securityHeaders,
        },
      },
    });

    const siteUrl = `https://${distribution.distributionDomainName}`;
    const client = userPool.addClient("Web", {
      generateSecret: false,
      authFlows: { userSrp: true },
      preventUserExistenceErrors: true,
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: [`${siteUrl}/auth/callback`, "http://localhost:5173/auth/callback"],
        logoutUrls: [`${siteUrl}/`, "http://localhost:5173/"],
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
    });

    new s3deploy.BucketDeployment(this, "DeploySite", {
      destinationBucket: site,
      sources: [
        s3deploy.Source.asset(path.join(root, "web", "dist")),
        s3deploy.Source.jsonData("config.json", {
          auth: "cognito",
          region: this.region,
          userPoolClientId: client.userPoolClientId,
          cognitoDomain: domain.baseUrl(),
        }),
      ],
      distribution,
      distributionPaths: ["/*"],
      memoryLimit: 512,
    });

    if (props.budgetEmail) {
      const limit = props.monthlyBudgetUsd ?? 50;
      new budgets.CfnBudget(this, "MonthlyBudget", {
        budget: { budgetName: "learn-graph-monthly", budgetType: "COST", timeUnit: "MONTHLY", budgetLimit: { amount: limit, unit: "USD" } },
        notificationsWithSubscribers: [80, 100].map((threshold) => ({
          notification: { notificationType: "ACTUAL", comparisonOperator: "GREATER_THAN", threshold, thresholdType: "PERCENTAGE" },
          subscribers: [{ subscriptionType: "EMAIL", address: props.budgetEmail! }],
        })),
      });
    }

    new CfnOutput(this, "SiteUrl", { value: siteUrl });
    new CfnOutput(this, "OpenAiSecretName", { value: openAiSecret.secretName });
    new CfnOutput(this, "UserPoolId", { value: userPool.userPoolId });
    new CfnOutput(this, "UserPoolClientId", { value: client.userPoolClientId });
    new CfnOutput(this, "CognitoDomain", { value: domain.baseUrl() });
  }
}
