import OpenAI from "openai";
import { getOpenAIKey } from "./secrets.js";
import { mockLLM } from "./mock-llm.js";

/** Latest OpenAI Luna model. Override with OPENAI_MODEL. */
export const MODEL = process.env.OPENAI_MODEL || "gpt-6-luna";
const EFFORT = process.env.OPENAI_REASONING_EFFORT ?? "low";

let client: OpenAI | null = null;
async function getClient(): Promise<OpenAI> {
  if (!client) client = new OpenAI({ apiKey: await getOpenAIKey(), timeout: 75_000, maxRetries: 1 });
  return client;
}

export interface JsonCall {
  name: string;
  system: string;
  user: string;
  schema: Record<string, unknown>;
}

export async function generateJson<T>(call: JsonCall): Promise<T> {
  if (process.env.MOCK_LLM === "1") return mockLLM.json(call) as T;
  const openai = await getClient();
  const res = await openai.responses.create({
    model: MODEL,
    ...(EFFORT ? { reasoning: { effort: EFFORT as "low" } } : {}),
    input: [
      { role: "system", content: call.system },
      { role: "user", content: call.user },
    ],
    text: { format: { type: "json_schema", name: call.name, schema: call.schema, strict: true } },
  });
  const text = res.output_text;
  if (!text) throw new Error("Model returned no output");
  return JSON.parse(text) as T;
}

export async function generateText(system: string, user: string): Promise<string> {
  if (process.env.MOCK_LLM === "1") return mockLLM.text(system, user);
  const openai = await getClient();
  const res = await openai.responses.create({
    model: MODEL,
    ...(EFFORT ? { reasoning: { effort: EFFORT as "low" } } : {}),
    input: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  return res.output_text.trim();
}
