import { generateJson, generateText } from "./llm.js";
import { outline } from "./book.js";
import type { Book, Keyword, NodeLocation, ProposedChapter } from "./types.js";

const STYLE = `You write chapters of a personal, AI-generated textbook. Write clearly for a curious adult
with no background in the subject: short sentences, concrete examples, no filler, no hype, no
headings or bullet lists inside paragraphs. Be accurate; if something is debated, say so briefly.`;

// ---------- Create book ----------

const tocSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "chapters"],
  properties: {
    title: { type: "string", description: "Short book title, 2-5 words, Title Case" },
    chapters: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "sections"],
        properties: {
          title: { type: "string" },
          sections: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["title"],
              properties: { title: { type: "string" } },
            },
          },
        },
      },
    },
  },
};

export interface GeneratedToc {
  title: string;
  chapters: { title: string; sections: { title: string }[] }[];
}

export function generateToc(topic: string): Promise<GeneratedToc> {
  return generateJson<GeneratedToc>({
    name: "table_of_contents",
    schema: tocSchema,
    system: `${STYLE}
Plan the table of contents for a short book that teaches the requested topic from the ground up.
Use 5-8 chapters with 2-4 sections each. Order from foundations to applications. Section titles
are short (1-5 words) and name one idea each.`,
    user: `Topic the reader wants to learn: ${topic}`,
  });
}

// ---------- Page content ----------

const pageSchema = {
  type: "object",
  additionalProperties: false,
  required: ["paragraphs", "keywords"],
  properties: {
    paragraphs: { type: "array", items: { type: "string" } },
    keywords: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["term", "definition", "questions"],
        properties: {
          term: { type: "string" },
          definition: { type: "string" },
          questions: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
};

export interface GeneratedPage {
  paragraphs: string[];
  keywords: Keyword[];
}

export function generatePage(book: Book, loc: NodeLocation): Promise<GeneratedPage> {
  const where =
    loc.kind === "section"
      ? `Write section ${loc.chapterIndex + 1}.${loc.sectionIndex + 1} "${loc.section.title}" of chapter ${loc.chapterIndex + 1} "${loc.chapter.title}".`
      : `The reader was reading section ${loc.chapterIndex + 1}.${loc.sectionIndex + 1} "${loc.section.title}"` +
        (loc.path.length > 1 ? `, then explored ${loc.path.slice(0, -1).map((n) => `"${n.title}"`).join(" → ")}` : "") +
        `, and opened the term "${loc.node.title}" as its own page. Write a focused page that explains "${loc.node.title}" in that context.`;

  return generateJson<GeneratedPage>({
    name: "page",
    schema: pageSchema,
    system: `${STYLE}
Return 3-6 paragraphs, 300-500 words in total. Pick 4-8 key terms the reader may want to explore
further and wrap the first mention of each in double square brackets, e.g. [[reference point]].
The text inside the brackets must match a keyword "term" exactly. Do not bracket the page's own
title. For each keyword give a plain one-line definition (at most 12 words) and 3-4 short questions
a curious reader might ask about it (at most 10 words each).`,
    user: `Book: "${book.title}" (topic: ${book.topic})

Table of contents:
${outline(book)}

${where}
Build on earlier sections; don't repeat what later sections will cover.`,
  });
}

// ---------- Ask about a term ----------

export function answerQuestion(book: Book, pageTitle: string, paragraphs: string[], term: string | null, question: string): Promise<string> {
  const plain = paragraphs.join("\n\n").replace(/\[\[([^\]]+)\]\]/g, "$1");
  return generateText(
    `${STYLE}
Answer the reader's question in 1-3 short paragraphs (under 150 words). Plain text, no markdown.`,
    `Book: "${book.title}". The reader is on the page "${pageTitle}":
"""
${plain}
"""
${term ? `They selected the term "${term}".\n` : ""}Question: ${question}`,
  );
}

// ---------- Refine ----------

const refineSchema = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "chapters"],
  properties: {
    reply: { type: "string", description: "One or two sentences to the reader about what you changed" },
    chapters: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["existingId", "title", "sections"],
        properties: {
          existingId: { type: ["string", "null"] },
          title: { type: "string" },
          sections: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["existingId", "title"],
              properties: {
                existingId: { type: ["string", "null"] },
                title: { type: "string" },
              },
            },
          },
        },
      },
    },
  },
};

export interface GeneratedRefine {
  reply: string;
  chapters: ProposedChapter[];
}

export function proposeRefine(book: Book, message: string): Promise<GeneratedRefine> {
  const history = book.refineLog
    .slice(-6)
    .map((m) => `${m.role === "user" ? "Reader" : "You"}: ${m.text}`)
    .join("\n");
  return generateJson<GeneratedRefine>({
    name: "refined_contents",
    schema: refineSchema,
    system: `You edit the table of contents of a personal textbook to match the reader's request.
Return the COMPLETE new table of contents in order. For every chapter or section you keep (even if
renamed or moved), set existingId to its id from the current contents. New items get existingId null.
Leave out anything the reader wants removed. Change only what the request calls for. Keep 2-5
sections per chapter and short titles.`,
    user: `Book: "${book.title}" (topic: ${book.topic})

Current contents:
${outline(book, true)}
${history ? `\nEarlier conversation:\n${history}\n` : ""}
Reader's request: ${message}`,
  });
}
