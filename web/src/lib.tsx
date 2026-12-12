import { useEffect, useState } from "react";
import type { Book, Chapter, ExploreNode, Section } from "../../api/src/types";

export interface Loc {
  kind: "section" | "explore";
  ci: number;
  si: number;
  chapter: Chapter;
  section: Section;
  path: ExploreNode[];
  node: Section | ExploreNode;
}

export function findNode(book: Book, id: string): Loc | null {
  const walk = (ns: ExploreNode[]): ExploreNode[] | null => {
    for (const n of ns) {
      if (n.id === id) return [n];
      const sub = walk(n.children);
      if (sub) return [n, ...sub];
    }
    return null;
  };
  for (let ci = 0; ci < book.chapters.length; ci++) {
    const chapter = book.chapters[ci];
    for (let si = 0; si < chapter.sections.length; si++) {
      const section = chapter.sections[si];
      if (section.id === id) return { kind: "section", ci, si, chapter, section, path: [], node: section };
      const path = walk(section.explorations);
      if (path) return { kind: "explore", ci, si, chapter, section, path, node: path[path.length - 1] };
    }
  }
  return null;
}

export const secNum = (ci: number, si: number) => `${ci + 1}.${si + 1}`;

/** Flat list of sections in reading order. */
export function sectionOrder(book: Book) {
  return book.chapters.flatMap((c, ci) => c.sections.map((s, si) => ({ s, ci, si })));
}

export function firstUnread(book: Book): string | null {
  const all = sectionOrder(book);
  return (all.find((x) => !x.s.done) ?? all[0])?.s.id ?? null;
}

/** Splits "text [[term]] more" into parts. */
export function splitKeywords(p: string): { text: string; term?: string }[] {
  const out: { text: string; term?: string }[] = [];
  const re = /\[\[([^\]]+)\]\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(p))) {
    if (m.index > last) out.push({ text: p.slice(last, m.index) });
    out.push({ text: m[1], term: m[1] });
    last = m.index + m[0].length;
  }
  if (last < p.length) out.push({ text: p.slice(last) });
  return out;
}

export function useIsPhone() {
  const q = "(max-width: 860px)";
  const [phone, setPhone] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setPhone(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · Learn Book` : "Learn Book";
  }, [title]);
}
