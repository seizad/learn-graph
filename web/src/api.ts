import type { Book, BookSummary, Page, QA } from "../../api/src/types";
import { getAccessToken, login } from "./auth";

export type { Book, BookSummary, Page, QA };

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await getAccessToken();
  if (!token) {
    await login();
    throw new Error("Redirecting to sign in…");
  }
  const r = await fetch(`/api${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401) {
    await login();
    throw new Error("Redirecting to sign in…");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 504 || r.status === 503) throw new Error("That took too long. Please try again.");
    throw new Error((data as { error?: string }).error || `Request failed (${r.status})`);
  }
  return data as T;
}

export const api = {
  listBooks: () => call<BookSummary[]>("GET", "/books"),
  createBook: (topic: string) => call<Book>("POST", "/books", { topic }),
  getBook: (id: string) => call<Book>("GET", `/books/${id}`),
  deleteBook: (id: string) => call<{ ok: true }>("DELETE", `/books/${id}`),
  getPage: (id: string, nodeId: string) => call<Page>("GET", `/books/${id}/pages/${nodeId}`),
  setDone: (id: string, nodeId: string, done: boolean) => call<Book>("POST", `/books/${id}/pages/${nodeId}/done`, { done }),
  ask: (id: string, nodeId: string, term: string | null, question: string) =>
    call<QA>("POST", `/books/${id}/pages/${nodeId}/ask`, { term, question }),
  explore: (id: string, nodeId: string, term: string) =>
    call<{ book: Book; nodeId: string }>("POST", `/books/${id}/pages/${nodeId}/explore`, { term }),
  refine: (id: string, message: string) => call<Book>("POST", `/books/${id}/refine`, { message }),
  applyRefine: (id: string) => call<Book>("POST", `/books/${id}/refine/apply`),
  discardRefine: (id: string) => call<Book>("POST", `/books/${id}/refine/discard`),
};
