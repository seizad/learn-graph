// Deterministic stand-in for OpenAI, used when MOCK_LLM=1 (local dev without a key, tests).
import type { JsonCall } from "./llm.js";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const mockLLM = {
  async json(call: JsonCall): Promise<unknown> {
    await delay(300);
    if (call.name === "table_of_contents") {
      const topic = /Topic the reader wants to learn: (.*)/.exec(call.user)?.[1] ?? "Something";
      const title = topic.replace(/^how\s+/i, "").replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 40);
      return {
        title,
        chapters: [
          { title: "Foundations", sections: [{ title: "What it is" }, { title: "Why it matters" }] },
          { title: "Core ideas", sections: [{ title: "The key mechanism" }, { title: "Common patterns" }, { title: "Edge cases" }] },
          { title: "In practice", sections: [{ title: "Real examples" }, { title: "Common mistakes" }] },
          { title: "Going further", sections: [{ title: "Open questions" }, { title: "Where to read next" }] },
        ],
      };
    }
    if (call.name === "page") {
      const title = /"([^"]+)"[^"]*$/.exec(call.user.split("\n").find((l) => l.startsWith("Write") || l.startsWith("The reader")) ?? "")?.[1] ?? "this idea";
      return {
        paragraphs: [
          `This page explains ${title}. Every idea rests on a [[reference point]], the baseline we compare things against.`,
          `A second idea is the [[feedback loop]]: outcomes change the inputs that produced them, which can stabilise or amplify a system.`,
          `Finally, keep the [[base rate]] in mind. How common something is matters more than how vivid one example feels.`,
        ],
        keywords: [
          { term: "reference point", definition: "The baseline outcomes are judged against.", questions: ["Who sets the reference point?", "Can it shift over time?", "Real-world examples"] },
          { term: "feedback loop", definition: "When outputs circle back to change inputs.", questions: ["Positive vs negative loops?", "How do loops break?", "Real-world examples"] },
          { term: "base rate", definition: "How often something happens in general.", questions: ["Why do people ignore it?", "How do I find base rates?", "Real-world examples"] },
        ],
      };
    }
    if (call.name === "refined_contents") {
      const ids = [...call.user.matchAll(/^(\d+)\. (.*) \[id=(\w+)\]$/gm)].map((m) => ({ title: m[2], id: m[3] }));
      const lines = call.user.split("\n");
      const chapters = ids.map((c) => {
        const start = lines.findIndex((l) => l.includes(`[id=${c.id}]`));
        const sections = [];
        for (let i = start + 1; i < lines.length && /^\s+\d+\.\d+ /.test(lines[i]); i++) {
          const m = /^\s+\d+\.\d+ (.*) \[id=(\w+)\]$/.exec(lines[i]);
          if (m) sections.push({ existingId: m[2], title: m[1] });
        }
        return { existingId: c.id, title: c.title, sections };
      });
      if (chapters[0]?.sections.length > 1) chapters[0].sections.pop();
      chapters.push({ existingId: null, title: "Requested additions", sections: [{ existingId: null, title: "Your new topic" }, { existingId: null, title: "Putting it together" }] } as never);
      return { reply: "I added a chapter for your request and trimmed chapter 1.", chapters };
    }
    throw new Error(`mock: unknown call ${call.name}`);
  },
  async text(_system: string, user: string): Promise<string> {
    await delay(300);
    const q = /Question: (.*)/.exec(user)?.[1] ?? "";
    return `Short answer to "${q}": this is a mock response. Set OPENAI_API_KEY and unset MOCK_LLM to get real answers.`;
  },
};
