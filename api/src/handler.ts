// AWS Lambda entry point (Function URL, payload v2), served at /api/* through CloudFront.
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { createApp } from "./app.js";
import { DynamoStore } from "./store.js";

const verifier = CognitoJwtVerifier.create({
  userPoolId: process.env.USER_POOL_ID!,
  // The pool has a single app client. (Its id isn't passed in, to avoid a CloudFormation
  // dependency cycle: client → CloudFront URL → function URL → function.)
  clientId: process.env.USER_POOL_CLIENT_ID || null,
  tokenUse: "access",
});
const app = createApp(new DynamoStore(process.env.TABLE_NAME!));

const json = (statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 => ({
  statusCode,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify(body),
});

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const auth = event.headers.authorization ?? event.headers.Authorization ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  let user: string;
  try {
    user = (await verifier.verify(token)).sub;
  } catch {
    return json(401, { error: "Sign in required" });
  }

  let body: unknown = null;
  if (event.body) {
    const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "Invalid JSON" });
    }
  }
  const res = await app({ method: event.requestContext.http.method, path: event.rawPath, body, user });
  return json(res.status, res.body);
}
