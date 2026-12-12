import { test } from "node:test";
import assert from "node:assert/strict";
import { applyProposal, buildBook, diffProposal, findNode, sanitizeProposal } from "./book.js";
import { createApp } from "./app.js";
import { FileStore } from "./store.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sample = () =>
  buildBook("econ", "Econ", [
    { title: "Foundations", sections: [{ title: "Rational choice" }, { title: "History" }] },
    { title: "Biases", sections: [{ title: "Anchoring" }] },
  ]);

test("diff and apply a proposal keeps progress on kept sections", () => {
  const book = sample();
  const [f, b] = book.chapters;
  f.sections[0].done = true;
  f.sections[0].explorations.push({ id: "x1", title: "Utility", children: [] });
  const proposed = sanitizeProposal(book, [
    { existingId: f.id, title: "Foundations", sections: [{ existingId: f.sections[0].id, title: "Rational choice" }] },
    { existingId: b.id, title: "Heuristics", sections: [{ existingId: b.sections[0].id, title: "Anchoring" }] },
    { existingId: null, title: "Behavioral finance", sections: [{ existingId: null, title: "Overconfidence" }] },
    { existingId: "bogus", title: "", sections: [] },
  ]);
  assert.equal(proposed.length, 3);
  const changes = diffProposal(book, proposed);
  assert.deepEqual(
    changes.map((c) => `${c.kind}:${c.label}`).sort(),
    ["add:3 Behavioral finance", "remove:1.2 History", "rename:Biases → Heuristics"].sort(),
  );
  const { chapters, removedSectionIds } = applyProposal(book, proposed);
  assert.equal(chapters[0].sections[0].done, true);
  assert.equal(chapters[0].sections[0].explorations[0].id, "x1");
  assert.equal(chapters[2].isNew, true);
  assert.deepEqual(removedSectionIds, [f.sections[1].id]);
});

test("app flow with mock model", async () => {
  process.env.MOCK_LLM = "1";
  const app = createApp(new FileStore(mkdtempSync(join(tmpdir(), "lg-"))));
  const call = (method: string, path: string, body: unknown = null) => app({ method, path, body, user: "u1" });

  const created = await call("POST", "/api/books", { topic: "How vaccines work" });
  assert.equal(created.status, 200);
  const book = created.body as ReturnType<typeof sample>;
  const sid = book.chapters[0].sections[0].id;

  const page = await call("GET", `/api/books/${book.id}/pages/${sid}`);
  assert.equal(page.status, 200);
  assert.ok((page.body as { keywords: unknown[] }).keywords.length > 0);

  const ex = await call("POST", `/api/books/${book.id}/pages/${sid}/explore`, { term: "base rate" });
  const exId = (ex.body as { nodeId: string }).nodeId;
  const exBook = (ex.body as { book: typeof book }).book;
  assert.equal(findNode(exBook, exId)?.kind, "explore");

  const ask = await call("POST", `/api/books/${book.id}/pages/${sid}/ask`, { term: "base rate", question: "Why?" });
  assert.equal(ask.status, 200);

  const ref = await call("POST", `/api/books/${book.id}/refine`, { message: "add more" });
  assert.ok((ref.body as typeof book).pendingProposal);
  const applied = await call("POST", `/api/books/${book.id}/refine/apply`);
  assert.equal((applied.body as typeof book).chapters.at(-1)?.isNew, true);

  const list = await call("GET", "/api/books");
  assert.equal((list.body as unknown[]).length, 1);

  const other = await app({ method: "GET", path: `/api/books/${book.id}`, body: null, user: "u2" });
  assert.equal(other.status, 404);
});
