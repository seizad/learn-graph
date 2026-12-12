import { randomUUID } from "node:crypto";
import type {
  Book,
  BookSummary,
  Change,
  Chapter,
  ExploreNode,
  NodeLocation,
  ProposedChapter,
  Section,
} from "./types.js";

export const newId = () => randomUUID().replace(/-/g, "").slice(0, 12);

export function findNode(book: Book, nodeId: string): NodeLocation | null {
  for (let ci = 0; ci < book.chapters.length; ci++) {
    const chapter = book.chapters[ci];
    for (let si = 0; si < chapter.sections.length; si++) {
      const section = chapter.sections[si];
      if (section.id === nodeId) {
        return { kind: "section", chapterIndex: ci, sectionIndex: si, chapter, section, path: [], node: section };
      }
      const path = findExplore(section.explorations, nodeId);
      if (path) {
        return {
          kind: "explore",
          chapterIndex: ci,
          sectionIndex: si,
          chapter,
          section,
          path,
          node: path[path.length - 1],
        };
      }
    }
  }
  return null;
}

function findExplore(nodes: ExploreNode[], id: string): ExploreNode[] | null {
  for (const n of nodes) {
    if (n.id === id) return [n];
    const sub = findExplore(n.children, id);
    if (sub) return [n, ...sub];
  }
  return null;
}

export const sectionLabel = (ci: number, si: number) => `${ci + 1}.${si + 1}`;

export function nodeLabel(loc: NodeLocation): string {
  if (loc.kind === "section") return `${sectionLabel(loc.chapterIndex, loc.sectionIndex)} ${loc.section.title}`;
  return loc.node.title;
}

export function summarize(book: Book): BookSummary {
  let sectionCount = 0;
  let doneCount = 0;
  for (const c of book.chapters) {
    for (const s of c.sections) {
      sectionCount++;
      if (s.done) doneCount++;
    }
  }
  const loc = book.lastNodeId ? findNode(book, book.lastNodeId) : null;
  let currentChapter = 1;
  if (loc) currentChapter = loc.chapterIndex + 1;
  else {
    const idx = book.chapters.findIndex((c) => c.sections.some((s) => !s.done));
    currentChapter = idx === -1 ? book.chapters.length : idx + 1;
  }
  return {
    id: book.id,
    title: book.title,
    updatedAt: book.updatedAt,
    sectionCount,
    doneCount,
    chapterCount: book.chapters.length,
    lastLabel: loc ? nodeLabel(loc) : null,
    currentChapter,
  };
}

/** Plain-text outline used as context in prompts. Includes ids when asked (for refine). */
export function outline(book: Book, withIds = false): string {
  return book.chapters
    .map((c, ci) => {
      const head = `${ci + 1}. ${c.title}${withIds ? ` [id=${c.id}]` : ""}`;
      const secs = c.sections
        .map((s, si) => `   ${sectionLabel(ci, si)} ${s.title}${withIds ? ` [id=${s.id}]` : ""}`)
        .join("\n");
      return `${head}\n${secs}`;
    })
    .join("\n");
}

export function buildBook(topic: string, title: string, chapters: { title: string; sections: { title: string }[] }[]): Book {
  const now = new Date().toISOString();
  return {
    id: newId(),
    title,
    topic,
    createdAt: now,
    updatedAt: now,
    refineLog: [],
    pendingProposal: null,
    chapters: chapters.map((c) => ({
      id: newId(),
      title: c.title,
      sections: c.sections.map((s) => ({ id: newId(), title: s.title, explorations: [] })),
    })),
  };
}

/** Clean a model-proposed structure: drop unknown/duplicate ids and empty chapters. */
export function sanitizeProposal(book: Book, proposed: ProposedChapter[]): ProposedChapter[] {
  const chapterIds = new Set(book.chapters.map((c) => c.id));
  const sectionIds = new Set(book.chapters.flatMap((c) => c.sections.map((s) => s.id)));
  const seen = new Set<string>();
  const keep = (id: string | null, valid: Set<string>) => {
    if (!id || !valid.has(id) || seen.has(id)) return null;
    seen.add(id);
    return id;
  };
  return proposed
    .map((c) => ({
      existingId: keep(c.existingId, chapterIds),
      title: c.title.trim(),
      sections: c.sections
        .map((s) => ({ existingId: keep(s.existingId, sectionIds), title: s.title.trim() }))
        .filter((s) => s.title),
    }))
    .filter((c) => c.title && c.sections.length > 0);
}

/** Human-readable diff between the current book and a proposed structure. */
export function diffProposal(book: Book, proposed: ProposedChapter[]): Change[] {
  const changes: Change[] = [];
  const oldSections = new Map<string, { label: string; title: string }>();
  const oldChapters = new Map<string, { label: string; title: string }>();
  book.chapters.forEach((c, ci) => {
    oldChapters.set(c.id, { label: `${ci + 1}`, title: c.title });
    c.sections.forEach((s, si) => oldSections.set(s.id, { label: sectionLabel(ci, si), title: s.title }));
  });
  const keptChapters = new Set<string>();
  const keptSections = new Set<string>();

  proposed.forEach((c, ci) => {
    if (c.existingId) {
      keptChapters.add(c.existingId);
      const old = oldChapters.get(c.existingId)!;
      if (old.title !== c.title) changes.push({ kind: "rename", label: `${old.title} → ${c.title}` });
    } else {
      changes.push({ kind: "add", label: `${ci + 1} ${c.title}` });
    }
    c.sections.forEach((s, si) => {
      if (s.existingId) {
        keptSections.add(s.existingId);
        const old = oldSections.get(s.existingId)!;
        if (old.title !== s.title) changes.push({ kind: "rename", label: `${old.label} ${old.title} → ${s.title}` });
      } else if (c.existingId) {
        // New section inside a new chapter is covered by the chapter's line.
        changes.push({ kind: "add", label: `${sectionLabel(ci, si)} ${s.title}` });
      }
    });
  });

  book.chapters.forEach((c, ci) => {
    if (!keptChapters.has(c.id)) {
      const anyKept = c.sections.some((s) => keptSections.has(s.id));
      if (!anyKept) {
        changes.push({ kind: "remove", label: `${ci + 1} ${c.title}` });
        return;
      }
    }
    c.sections.forEach((s, si) => {
      if (!keptSections.has(s.id)) changes.push({ kind: "remove", label: `${sectionLabel(ci, si)} ${s.title}` });
    });
  });
  return changes;
}

/** Apply a proposal. Returns the new chapters and the ids of sections that were dropped. */
export function applyProposal(book: Book, proposed: ProposedChapter[]): { chapters: Chapter[]; removedSectionIds: string[] } {
  const oldChapters = new Map(book.chapters.map((c) => [c.id, c]));
  const oldSections = new Map<string, Section>();
  book.chapters.forEach((c) => c.sections.forEach((s) => oldSections.set(s.id, s)));
  const used = new Set<string>();

  const chapters: Chapter[] = proposed.map((pc) => {
    const old = pc.existingId ? oldChapters.get(pc.existingId) : undefined;
    return {
      id: old?.id ?? newId(),
      title: pc.title,
      ...(old ? (old.isNew ? { isNew: true } : {}) : { isNew: true }),
      sections: pc.sections.map((ps) => {
        const os = ps.existingId ? oldSections.get(ps.existingId) : undefined;
        if (os) {
          used.add(os.id);
          return { ...os, title: ps.title };
        }
        return { id: newId(), title: ps.title, explorations: [] };
      }),
    };
  });
  const removedSectionIds = [...oldSections.keys()].filter((id) => !used.has(id));
  return { chapters, removedSectionIds };
}

/** All node ids under a section (the section and its explorations). */
export function nodeIdsUnder(section: Section): string[] {
  const out = [section.id];
  const walk = (ns: ExploreNode[]) => ns.forEach((n) => (out.push(n.id), walk(n.children)));
  walk(section.explorations);
  return out;
}
