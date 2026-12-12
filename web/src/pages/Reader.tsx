import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { ExploreNode } from "../../../api/src/types";
import { api } from "../api";
import KeywordPanel from "../components/KeywordPanel";
import { BackLink, ErrorBox, Icon, Sheet } from "../components/ui";
import { findNode, secNum, sectionOrder, splitKeywords, useIsPhone, useTitle } from "../lib";
import { setBook, setPage, useBook, usePage } from "../store";

function NavExplorations({ nodes, bookId, activeId, depth }: { nodes: ExploreNode[]; bookId: string; activeId: string; depth: number }) {
  return (
    <>
      {nodes.map((n) => (
        <div key={n.id} style={{ display: "contents" }}>
          <Link
            className={`toc-link${n.id === activeId ? " active" : ""}`}
            to={`/b/${bookId}/n/${n.id}`}
            style={{ paddingLeft: 22 + depth * 16 }}
            aria-current={n.id === activeId ? "page" : undefined}
          >
            <span className="dot" />
            {n.title}
          </Link>
          <NavExplorations nodes={n.children} bookId={bookId} activeId={activeId} depth={depth + 1} />
        </div>
      ))}
    </>
  );
}

export default function Reader() {
  const { bookId = "", nodeId = "" } = useParams();
  const nav = useNavigate();
  const phone = useIsPhone();
  const { book, error: bookError } = useBook(bookId);
  const page = usePage(bookId, nodeId);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const loc = book ? findNode(book, nodeId) : null;
  useTitle(loc ? (loc.kind === "section" ? `${secNum(loc.ci, loc.si)} ${loc.node.title}` : loc.node.title) : "");

  const load = useCallback(() => {
    setError("");
    api.getPage(bookId, nodeId).then(setPage).catch((e) => setError(e.message));
  }, [bookId, nodeId]);

  useEffect(() => {
    setSelected(null);
    setSheetOpen(false);
    load();
    document.querySelector(".article")?.scrollTo(0, 0);
  }, [load]);

  const keyword = page && selected ? page.keywords.find((k) => k.term.toLowerCase() === selected.toLowerCase()) ?? null : null;

  async function toggleDone(done: boolean) {
    setBook(await api.setDone(bookId, nodeId, done));
  }

  async function openAsPage(term: string) {
    const r = await api.explore(bookId, nodeId, term);
    setBook(r.book);
    nav(`/b/${bookId}/n/${r.nodeId}`);
  }

  function pick(term: string) {
    setSelected(term);
    if (phone) setSheetOpen(true);
  }

  if (book && !loc) {
    return (
      <div className="screen">
        <header className="topbar"><BackLink to={`/b/${bookId}`} label="Back to contents" /></header>
        <div style={{ padding: 40 }}><ErrorBox error="This page is no longer in the book." /></div>
      </div>
    );
  }

  // Next section in reading order (for explore pages: the section after the one they came from).
  const order = book ? sectionOrder(book) : [];
  const idx = loc ? order.findIndex((x) => x.s.id === loc.section.id) : -1;
  const next = idx >= 0 ? order[idx + 1] : undefined;
  const heading = loc ? (loc.kind === "section" ? `${secNum(loc.ci, loc.si)} ${loc.node.title}` : loc.node.title) : "";

  const article = (
    <article className="article">
      <div className="article-inner">
        {loc?.kind === "explore" && (
          <nav className="crumb" aria-label="Where this page came from">
            <Link to={`/b/${bookId}/n/${loc.section.id}`}>{secNum(loc.ci, loc.si)} {loc.section.title}</Link>
            {loc.path.slice(0, -1).map((n) => (
              <span key={n.id} style={{ display: "contents" }}>
                <span aria-hidden="true">›</span>
                <Link to={`/b/${bookId}/n/${n.id}`}>{n.title}</Link>
              </span>
            ))}
          </nav>
        )}
        <h1 className={phone ? "sr-only" : undefined}>{heading || <span className="skeleton" style={{ display: "block", height: 34, width: "50%" }} />}</h1>
        {(error || bookError) && <ErrorBox error={error || bookError} onRetry={load} />}
        {!page && !error && (
          <>
            <div className="writing" aria-live="polite"><span className="spinner" /> Writing this page…</div>
            {[96, 88, 92, 70, 0, 94, 85, 60].map((w, i) =>
              w ? <div key={i} className="skeleton" style={{ height: 16, width: `${w}%` }} /> : <div key={i} style={{ height: 8 }} />,
            )}
          </>
        )}
        {page?.paragraphs.map((p, i) => (
          <p key={i}>
            {splitKeywords(p).map((part, j) =>
              part.term ? (
                <button
                  key={j}
                  className={`kw${selected?.toLowerCase() === part.term.toLowerCase() ? " sel" : ""}`}
                  onClick={() => pick(part.term!)}
                  aria-label={`Explore ${part.term}`}
                >
                  {part.text}
                </button>
              ) : (
                <span key={j}>{part.text}</span>
              ),
            )}
          </p>
        ))}
        {page && loc && (
          <div className="article-foot">
            <label className="mark-read">
              <input type="checkbox" checked={!!loc.node.done} onChange={(e) => toggleDone(e.target.checked)} />
              Mark as read
            </label>
            {next ? (
              <Link
                className="next-link"
                to={`/b/${bookId}/n/${next.s.id}`}
                onClick={() => {
                  if (loc.kind === "section" && !loc.node.done) toggleDone(true).catch(() => {});
                }}
              >
                Next: {secNum(next.ci, next.si)} {next.s.title} →
              </Link>
            ) : (
              <Link className="next-link" to={`/b/${bookId}`} onClick={() => !loc.node.done && toggleDone(true).catch(() => {})}>
                Finish book →
              </Link>
            )}
          </div>
        )}
      </div>
    </article>
  );

  return (
    <div className="screen fixed">
      <header className="topbar">
        <BackLink to={`/b/${bookId}`} label="Back to contents" />
        <span className="title">{phone ? heading : book?.title}</span>
        <span className="spacer" />
        {phone && page && (
          <button className="icon-btn" aria-label="Explore terms and ask questions" onClick={() => setSheetOpen(true)}>
            <Icon.chat />
          </button>
        )}
      </header>

      <div className="split">
        {loc && book && (
          <nav className="reader-nav tablet-only" aria-label="Chapter contents">
            <span className="label">{loc.ci + 1} · {loc.chapter.title}</span>
            {loc.chapter.sections.map((s, si) => (
              <div key={s.id} style={{ display: "contents" }}>
                <Link
                  className={`toc-link${s.id === nodeId ? " active" : ""}`}
                  to={`/b/${bookId}/n/${s.id}`}
                  aria-current={s.id === nodeId ? "page" : undefined}
                >
                  {secNum(loc.ci, si)} {s.title}
                  {s.done && <span className="check" aria-label="read">✓</span>}
                </Link>
                <NavExplorations nodes={s.explorations} bookId={bookId} activeId={nodeId} depth={0} />
              </div>
            ))}
          </nav>
        )}
        {article}
        {!phone && page && (
          <aside className="aside" aria-label={keyword ? `Explore ${keyword.term}` : "Explore this page"}>
            <KeywordPanel
              bookId={bookId}
              page={page}
              keyword={keyword}
              onClose={keyword ? () => setSelected(null) : undefined}
              onOpenAsPage={openAsPage}
              onPickKeyword={pick}
            />
          </aside>
        )}
      </div>

      {phone && sheetOpen && page && (
        <Sheet label={keyword ? `Explore ${keyword.term}` : "Explore this page"} onClose={() => setSheetOpen(false)}>
          <KeywordPanel
            bookId={bookId}
            page={page}
            keyword={keyword}
            onClose={() => setSheetOpen(false)}
            onOpenAsPage={openAsPage}
            onPickKeyword={pick}
          />
        </Sheet>
      )}
    </div>
  );
}
