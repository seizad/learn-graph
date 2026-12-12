// Local API server: `npm run dev:api`. Uses a JSON file store and skips auth (user "dev").
// Set OPENAI_API_KEY for real generation, or MOCK_LLM=1 to run without a key.
import { createServer } from "node:http";
import { createApp } from "./app.js";
import { FileStore } from "./store.js";
import { MODEL } from "./llm.js";

const app = createApp(new FileStore(process.env.DEV_DATA_DIR || ".dev-data"));
const port = Number(process.env.PORT || 8787);

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  let body: unknown = null;
  if (chunks.length) {
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      body = null;
    }
  }
  const url = new URL(req.url ?? "/", "http://localhost");
  const out = await app({ method: req.method ?? "GET", path: url.pathname, body, user: "dev" });
  res.writeHead(out.status, { "content-type": "application/json" });
  res.end(JSON.stringify(out.body));
}).listen(port, () => {
  console.log(`API on http://localhost:${port} (model: ${process.env.MOCK_LLM === "1" ? "mock" : MODEL})`);
});
