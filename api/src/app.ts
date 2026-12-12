import {
  applyProposal,
  buildBook,
  diffProposal,
  findNode,
  newId,
  nodeIdsUnder,
  sanitizeProposal,
  summarize,
} from "./book.js";
import { answerQuestion, generatePage, generateToc, proposeRefine } from "./prompts.js";
import type { Store } from "./store.js";
import type { Book, ExploreNode, Page } from "./types.js";

export interface Req {
  method: string;
  path: string;
  body: unknown;
  user: string;
}
export interface Res {
  status: number;
  body: unknown;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const DAILY_LIMIT = Number(process.env.DAILY_GENERATION_LIMIT || 300);

const str = (v: unknown, name: string, max = 500): string => {
  if (typeof v !== "string" || !v.trim()) throw new HttpError(400, `${name} is required`);
  return v.trim().slice(0, max);
};

export function createApp(store: Store) {
  async function spend(user: string) {
    const n = await store.bumpUsage(user);
    if (n > DAILY_LIMIT) throw new HttpError(429, "Daily generation limit reached. Try again tomorrow.");
  }

  async function loadBook(user: string, id: string): Promise<Book> {
    const b = await store.getBook(user, id);
    if (!b) throw new HttpError(404, "Book not found");
    return b;
  }

  async function save(user: string, book: Book) {
    book.updatedAt = new Date().toISOString();
    await store.putBook(user, book);
    return book;
  }

  type Handler = (req: Req, params: string[]) => Promise<unknown>;
  const routes: [string, RegExp, Handler][] = [
    ["GET", /^\/api\/books$/, async ({ user }) => {
      const books = await store.listBooks(user);
      return books.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(summarize);
    }],

    ["POST", /^\/api\/books$/, async ({ user, body }) => {
      const topic = str((body as { topic?: string })?.topic, "topic", 300);
      await spend(user);
      const toc = await generateToc(topic);
      const book = buildBook(topic, toc.title || topic, toc.chapters.filter((c) => c.sections.length));
      return save(user, book);
    }],

    ["GET", /^\/api\/books\/(\w+)$/, async ({ user }, [id]) => loadBook(user, id)],

    ["DELETE", /^\/api\/books\/(\w+)$/, async ({ user }, [id]) => {
      await store.deleteBook(user, id);
      return { ok: true };
    }],

    // Get (or generate) a page's content. Also records it as the last page read.
    ["GET", /^\/api\/books\/(\w+)\/pages\/(\w+)$/, async ({ user }, [id, nodeId]) => {
      const book = await loadBook(user, id);
      const loc = findNode(book, nodeId);
      if (!loc) throw new HttpError(404, "Page not found");
      let page = await store.getPage(user, id, nodeId);
      if (!page) {
        await spend(user);
        const gen = await generatePage(book, loc);
        const terms = new Set(gen.keywords.map((k) => k.term.toLowerCase()));
        page = {
          bookId: id,
          nodeId,
          title: loc.node.title,
          // Drop brackets the model added around terms it didn't define.
          paragraphs: gen.paragraphs.map((p) =>
            p.replace(/\[\[([^\]]+)\]\]/g, (m, t: string) => (terms.has(t.toLowerCase()) ? m : t)),
          ),
          keywords: gen.keywords,
          qa: [],
          generatedAt: new Date().toISOString(),
        };
        await store.putPage(user, page);
      }
      // Re-read the book: generation can take a while and the reader may have changed it meanwhile.
      const fresh = await loadBook(user, id);
      const freshLoc = findNode(fresh, nodeId);
      if (freshLoc) {
        fresh.lastNodeId = nodeId;
        if (freshLoc.chapter.isNew) delete freshLoc.chapter.isNew;
        await save(user, fresh);
      }
      return page;
    }],

    ["POST", /^\/api\/books\/(\w+)\/pages\/(\w+)\/done$/, async ({ user, body }, [id, nodeId]) => {
      const book = await loadBook(user, id);
      const loc = findNode(book, nodeId);
      if (!loc) throw new HttpError(404, "Page not found");
      loc.node.done = (body as { done?: boolean })?.done !== false;
      return save(user, book);
    }],

    ["POST", /^\/api\/books\/(\w+)\/pages\/(\w+)\/ask$/, async ({ user, body }, [id, nodeId]) => {
      const b = body as { term?: string | null; question?: string };
      const question = str(b?.question, "question", 400);
      const term = typeof b?.term === "string" && b.term.trim() ? b.term.trim().slice(0, 100) : null;
      const book = await loadBook(user, id);
      const page = await store.getPage(user, id, nodeId);
      if (!page) throw new HttpError(404, "Open the page first");
      await spend(user);
      const answer = await answerQuestion(book, page.title, page.paragraphs, term, question);
      const qa = { term, question, answer, at: new Date().toISOString() };
      page.qa = [...(page.qa ?? []), qa].slice(-50);
      await store.putPage(user, page);
      return qa;
    }],

    // "Open as a page": add an exploration node under the current page.
    ["POST", /^\/api\/books\/(\w+)\/pages\/(\w+)\/explore$/, async ({ user, body }, [id, nodeId]) => {
      const term = str((body as { term?: string })?.term, "term", 100);
      const book = await loadBook(user, id);
      const loc = findNode(book, nodeId);
      if (!loc) throw new HttpError(404, "Page not found");
      const siblings: ExploreNode[] = loc.kind === "section" ? loc.section.explorations : (loc.node as ExploreNode).children;
      let node = siblings.find((n) => n.title.toLowerCase() === term.toLowerCase());
      if (!node) {
        node = { id: newId(), title: term.charAt(0).toUpperCase() + term.slice(1), children: [] };
        siblings.push(node);
        await save(user, book);
      }
      return { book, nodeId: node.id };
    }],

    ["POST", /^\/api\/books\/(\w+)\/refine$/, async ({ user, body }, [id]) => {
      const message = str((body as { message?: string })?.message, "message", 1000);
      const book = await loadBook(user, id);
      await spend(user);
      const out = await proposeRefine(book, message);
      const chapters = sanitizeProposal(book, out.chapters);
      if (!chapters.length) throw new HttpError(502, "The model returned an empty book. Try rephrasing.");
      const changes = diffProposal(book, chapters);
      const now = new Date().toISOString();
      book.refineLog = [...book.refineLog, { role: "user" as const, text: message, at: now }].slice(-20);
      if (!changes.length) {
        book.refineLog.push({ role: "assistant", text: out.reply || "No changes needed.", at: now });
        book.pendingProposal = null;
      } else {
        book.pendingProposal = { id: newId(), reply: out.reply, changes, chapters };
      }
      return save(user, book);
    }],

    ["POST", /^\/api\/books\/(\w+)\/refine\/apply$/, async ({ user }, [id]) => {
      const book = await loadBook(user, id);
      const p = book.pendingProposal;
      if (!p) throw new HttpError(409, "Nothing to apply");
      const removedSections = book.chapters.flatMap((c) => c.sections);
      const { chapters, removedSectionIds } = applyProposal(book, p.chapters);
      const removedNodeIds = removedSections.filter((s) => removedSectionIds.includes(s.id)).flatMap(nodeIdsUnder);
      book.chapters = chapters;
      book.pendingProposal = null;
      book.refineLog.push({ role: "assistant", text: `${p.reply} (applied)`, at: new Date().toISOString() });
      if (book.lastNodeId && !findNode(book, book.lastNodeId)) delete book.lastNodeId;
      await save(user, book);
      if (removedNodeIds.length) await store.deletePages(user, id, removedNodeIds);
      return book;
    }],

    ["POST", /^\/api\/books\/(\w+)\/refine\/discard$/, async ({ user }, [id]) => {
      const book = await loadBook(user, id);
      if (book.pendingProposal) {
        book.refineLog.push({ role: "assistant", text: `${book.pendingProposal.reply} (discarded)`, at: new Date().toISOString() });
        book.pendingProposal = null;
      }
      return save(user, book);
    }],
  ];

  return async function handle(req: Req): Promise<Res> {
    try {
      for (const [method, re, fn] of routes) {
        if (method !== req.method) continue;
        const m = re.exec(req.path);
        if (m) return { status: 200, body: await fn(req, m.slice(1)) };
      }
      return { status: 404, body: { error: "Not found" } };
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: e.message } };
      console.error(e);
      return { status: 500, body: { error: "Something went wrong generating this. Please try again." } };
    }
  };
}

export type { Page };
