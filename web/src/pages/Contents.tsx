import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Chapter, ExploreNode } from "../../../api/src/types";
import { api, type Book } from "../api";
import RefinePanel from "../components/RefinePanel";
import { BackLink, ErrorBox, Icon, Menu, Sheet } from "../components/ui";
import { findNode, firstUnread, secNum, useIsPhone, useTitle } from "../lib";
import { forgetBook, useBook } from "../store";

function Explorations({ nodes, bookId, depth, phone }: { nodes: ExploreNode[]; bookId: string; depth: number; phone: boolean }) {
  return (
    <>
      {nodes.map((n) => (
        <div key={n.id} style={{ display: "contents" }}>
          <Link
            className={phone ? "p-exp" : "exp"}
            to={`/b/${bookId}/n/${n.id}`}
            style={{ paddingLeft: phone ? 66 + depth * 16 : 40 + depth * 20 }}
          >
            <span className="dot" />
            {n.title}
          </Link>
          <Explorations nodes={n.children} bookId={bookId} depth={depth + 1} phone={phone} />
        </div>
      ))}
    </>
  );
}

function ChapterBlock({ book, chapter, ci, currentId }: { book: Book; chapter: Chapter; ci: number; currentId: string | null }) {
  return (
    <div className="ch">
      <div className="cht">
        <span>{ci + 1}</span>
        {chapter.title}
        {chapter.isNew && <span className="badge-new">New</span>}
      </div>
      {chapter.sections.map((s, si) => (
        <div key={s.id} style={{ display: "contents" }}>
          <Link className={`sec${s.id === currentId ? " current" : ""}`} to={`/b/${book.id}/n/${s.id}`}>
            <span className="num">{secNum(ci, si)}</span>
            {s.title}
            {s.done && <span className="done" aria-label="read">✓</span>}
          </Link>
          <Explorations nodes={s.explorations} bookId={book.id} depth={0} phone={false} />
        </div>
      ))}
    </div>
  );
}

export default function Contents() {
  const { bookId = "" } = useParams();
  const { book, reload, error: loadError } = useBook(bookId);
  const phone = useIsPhone();
  const nav = useNavigate();
  const [refineOpen, setRefineOpen] = useState(false);
  useTitle(book?.title ?? "");

  const lastLoc = book?.lastNodeId ? findNode(book, book.lastNodeId) : null;
  const currentId = lastLoc?.section.id ?? null;
  const [openChapters, setOpenChapters] = useState<Set<string> | null>(null);

  if (!book) {
    return (
      <div className="screen">
        <header className="topbar"><BackLink to="/" label="Back to library" /></header>
        <div style={{ padding: 40 }}>
          {loadError ? <ErrorBox error={loadError} onRetry={reload} /> : <Loading />}
        </div>
      </div>
    );
  }

  const continueId = book.lastNodeId && findNode(book, book.lastNodeId) ? book.lastNodeId : firstUnread(book);
  const half = Math.ceil(book.chapters.length / 2);
  const expanded = openChapters ?? new Set(lastLoc ? [lastLoc.chapter.id] : book.chapters[0] ? [book.chapters[0].id] : []);
  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpenChapters(next);
  };

  async function del() {
    if (!book || !confirm(`Delete “${book.title}”? This can't be undone.`)) return;
    await api.deleteBook(book.id);
    forgetBook(book.id);
    nav("/");
  }

  return (
    <div className="screen fixed">
      <header className="topbar">
        <BackLink to="/" label="Back to library" />
        <span className="title">{book.title}</span>
        <span className="spacer" />
        {continueId && (
          <Link to={`/b/${book.id}/n/${continueId}`} className="btn secondary small tablet-only">
            {book.lastNodeId ? "Continue reading" : "Start reading"}
          </Link>
        )}
        <Menu label="Book options" button={<button className="icon-btn" aria-label="Book options"><Icon.more /></button>}>
          <button className="danger" onClick={del}>Delete book</button>
        </Menu>
      </header>

      {phone ? (
        <>
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }} className="p-toc">
            {book.chapters.map((c, ci) => {
              const open = expanded.has(c.id);
              const allDone = c.sections.every((s) => s.done);
              return (
                <div key={c.id}>
                  <button className="chr" aria-expanded={open} onClick={() => toggle(c.id)}>
                    <span className="n">{ci + 1}</span>
                    {c.title}
                    {c.isNew ? <span className="badge-new">New</span> : allDone ? <span className="tick" aria-label="read">✓</span> : null}
                  </button>
                  {open && (
                    <div className="p-secs">
                      {c.sections.map((s, si) => (
                        <div key={s.id}>
                          <Link className={`p-sec${s.id === currentId ? " current" : ""}`} to={`/b/${book.id}/n/${s.id}`}>
                            {secNum(ci, si)} {s.title}
                            {s.done && <span className="done" aria-label="read">✓</span>}
                          </Link>
                          <Explorations nodes={s.explorations} bookId={book.id} depth={0} phone />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <button className="fab" onClick={() => setRefineOpen(true)}>
            <Icon.chat />
            Refine
            {book.pendingProposal && <span className="dot" style={{ marginLeft: 2 }} aria-label="proposal waiting" />}
          </button>
          {refineOpen && (
            <Sheet label="Refine this book" onClose={() => setRefineOpen(false)}>
              <div style={{ display: "flex", flexDirection: "column", minHeight: "60dvh", maxHeight: "80dvh" }}>
                <RefinePanel book={book} onClose={() => setRefineOpen(false)} />
              </div>
            </Sheet>
          )}
        </>
      ) : (
        <div className="split">
          <main className="toc-main">
            <div className="toc-grid">
              <div className="toc-col">
                {book.chapters.slice(0, half).map((c, i) => <ChapterBlock key={c.id} book={book} chapter={c} ci={i} currentId={currentId} />)}
              </div>
              <div className="toc-col">
                {book.chapters.slice(half).map((c, i) => <ChapterBlock key={c.id} book={book} chapter={c} ci={i + half} currentId={currentId} />)}
              </div>
            </div>
          </main>
          <aside className="aside" aria-label="Refine this book">
            <RefinePanel book={book} />
          </aside>
        </div>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 480 }}>
      {[70, 90, 60, 80].map((w, i) => <div key={i} className="skeleton" style={{ height: 18, width: `${w}%` }} />)}
    </div>
  );
}
