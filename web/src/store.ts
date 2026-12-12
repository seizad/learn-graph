import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { api, type Book, type Page } from "./api";

// Tiny in-memory cache shared by the Contents and Reader screens.
const books = new Map<string, Book>();
const pages = new Map<string, Page>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

export function setBook(b: Book) {
  books.set(b.id, b);
  emit();
}
export function forgetBook(id: string) {
  books.delete(id);
  for (const k of pages.keys()) if (k.startsWith(`${id}/`)) pages.delete(k);
  emit();
}
export function setPage(p: Page) {
  pages.set(`${p.bookId}/${p.nodeId}`, p);
  emit();
}
export const cachedPage = (bookId: string, nodeId: string) => pages.get(`${bookId}/${nodeId}`);

export function useBook(id: string) {
  useSyncExternalStore(subscribe, () => version);
  const book = books.get(id) ?? null;
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    setError("");
    return api.getBook(id).then(setBook).catch((e: Error) => setError(e.message));
  }, [id]);
  useEffect(() => {
    // Always refresh in the background so progress from other devices shows up.
    reload();
  }, [reload]);
  return { book, reload, error };
}

export function usePage(bookId: string, nodeId: string) {
  useSyncExternalStore(subscribe, () => version);
  return pages.get(`${bookId}/${nodeId}`) ?? null;
}
