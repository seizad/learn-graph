import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type BookSummary } from "../api";
import { AccountMenu, ErrorBox, Icon } from "../components/ui";
import { setBook } from "../store";
import { useTitle } from "../lib";

export default function Library() {
  useTitle("");
  const nav = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [topic, setTopic] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const load = () => {
    setLoadError("");
    api.listBooks().then(setBooks).catch((e) => setLoadError(e.message));
  };
  useEffect(load, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!topic.trim() || creating) return;
    setCreating(true);
    setError("");
    try {
      const book = await api.createBook(topic.trim());
      setBook(book);
      nav(`/b/${book.id}`);
    } catch (err) {
      setError((err as Error).message);
      setCreating(false);
    }
  }

  return (
    <div className="screen">
      <header className="topbar home">
        <Link to="/" className="brand">Learn Book</Link>
        <AccountMenu />
      </header>

      <main className="library">
        <section className="create">
          <h1>What do you want to learn?</h1>
          <form onSubmit={create}>
            <label htmlFor="topic" className="sr-only">Topic</label>
            <input
              id="topic"
              ref={input}
              className="input"
              placeholder="e.g. How vaccines work"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              disabled={creating}
              maxLength={300}
              autoComplete="off"
            />
            <button className="btn" type="submit" disabled={creating}>
              {creating ? <span className="spinner" /> : null}
              {creating ? "Creating…" : "Create book"}
            </button>
          </form>
          {creating && <div className="create-status" aria-live="polite">Planning the chapters for “{topic.trim()}”. This takes a few seconds.</div>}
          {error && <ErrorBox error={error} />}
        </section>

        <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <h2>Your books</h2>
          {loadError && <ErrorBox error={loadError} onRetry={load} />}
          <div className="books">
            {books === null && !loadError &&
              [0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 150 }} />)}
            {books?.map((b, i) => {
              const pct = b.sectionCount ? Math.round((b.doneCount / b.sectionCount) * 100) : 0;
              return (
                <Link key={b.id} to={`/b/${b.id}`} className="book">
                  <div className={`cover c${i % 4}`}>{b.title}</div>
                  <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${b.title} progress`}>
                    <div style={{ width: `${Math.max(pct, 2)}%` }} />
                  </div>
                  <span className="meta">
                    {b.lastLabel ? `Reading ${b.lastLabel}` : `Chapter ${b.currentChapter} of ${b.chapterCount}`}
                  </span>
                </Link>
              );
            })}
            {books && (
              <button className="new-book" onClick={() => input.current?.focus()}>
                <Icon.plus />
                New book
              </button>
            )}
          </div>
          {books?.length === 0 && <p className="empty-books">Type a topic above and Learn Book writes you a book about it, one chapter at a time.</p>}
        </section>
      </main>
    </div>
  );
}
