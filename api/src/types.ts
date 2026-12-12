// Shared data model. The web app imports these types too (type-only).

export interface ExploreNode {
  id: string;
  /** The keyword this page explores, e.g. "Endowment effect". */
  title: string;
  done?: boolean;
  children: ExploreNode[];
}

export interface Section {
  id: string;
  title: string;
  done?: boolean;
  /** Keyword pages opened from this section ("Open as a page"). */
  explorations: ExploreNode[];
}

export interface Chapter {
  id: string;
  title: string;
  /** Added by a Refine request and not yet opened: shows the "New" badge. */
  isNew?: boolean;
  sections: Section[];
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  at: string;
}

export interface Change {
  kind: "add" | "remove" | "rename";
  label: string;
}

export interface ProposedSection {
  existingId: string | null;
  title: string;
}

export interface ProposedChapter {
  existingId: string | null;
  title: string;
  sections: ProposedSection[];
}

export interface Proposal {
  id: string;
  reply: string;
  changes: Change[];
  chapters: ProposedChapter[];
}

export interface Book {
  id: string;
  title: string;
  topic: string;
  createdAt: string;
  updatedAt: string;
  chapters: Chapter[];
  /** Last page the reader opened. */
  lastNodeId?: string;
  refineLog: ChatMessage[];
  pendingProposal?: Proposal | null;
}

export interface BookSummary {
  id: string;
  title: string;
  updatedAt: string;
  sectionCount: number;
  doneCount: number;
  chapterCount: number;
  /** "3.1 Loss aversion" or null. */
  lastLabel: string | null;
  /** 1-based chapter the reader is in. */
  currentChapter: number;
}

export interface Keyword {
  term: string;
  definition: string;
  questions: string[];
}

export interface QA {
  term: string | null;
  question: string;
  answer: string;
  at: string;
}

export interface Page {
  bookId: string;
  nodeId: string;
  title: string;
  /** Paragraphs; key terms are wrapped as [[term]]. */
  paragraphs: string[];
  keywords: Keyword[];
  qa: QA[];
  generatedAt: string;
}

/** Where a node sits in the book. */
export interface NodeLocation {
  kind: "section" | "explore";
  chapterIndex: number;
  sectionIndex: number;
  chapter: Chapter;
  section: Section;
  /** For explore nodes: chain from the section's first-level exploration down to the node. */
  path: ExploreNode[];
  node: Section | ExploreNode;
}
