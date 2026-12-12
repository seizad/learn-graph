import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

let cached: string | null = null;

/**
 * The OpenAI key comes from OPENAI_API_KEY (local dev) or from the Secrets Manager
 * secret named by OPENAI_SECRET_ID (deployed). The secret may hold the raw key or
 * JSON like {"OPENAI_API_KEY":"sk-..."}.
 */
export async function getOpenAIKey(): Promise<string> {
  if (cached) return cached;
  if (process.env.OPENAI_API_KEY) return (cached = process.env.OPENAI_API_KEY);
  const id = process.env.OPENAI_SECRET_ID;
  if (!id) throw new Error("Set OPENAI_API_KEY or OPENAI_SECRET_ID");
  const sm = new SecretsManagerClient({});
  const out = await sm.send(new GetSecretValueCommand({ SecretId: id }));
  let value = (out.SecretString ?? "").trim();
  if (value.startsWith("{")) {
    const obj = JSON.parse(value) as Record<string, string>;
    value = obj.OPENAI_API_KEY ?? obj.apiKey ?? obj.key ?? Object.values(obj)[0] ?? "";
  }
  if (!value.startsWith("sk-")) throw new Error(`Secret ${id} does not hold an OpenAI API key yet`);
  return (cached = value);
}
