import { useEffect, useRef, useState } from "react";
import type { Keyword } from "../../../api/src/types";
import { api, type Page } from "../api";
import { setPage } from "../store";
import { ErrorBox, Icon } from "./ui";

interface Props {
  bookId: string;
  page: Page;
  keyword: Keyword | null;
  onClose?: () => void;
  onOpenAsPage: (term: string) => Promise<void>;
  onPickKeyword: (term: string) => void;
}

/** Side panel (tablet) / sheet body (phone) to explore a highlighted term. */
export default function KeywordPanel({ bookId, page, keyword, onClose, onOpenAsPage, onPickKeyword }: Props) {
  const [own, setOwn] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const term = keyword?.term ?? null;
  const qas = (page.qa ?? []).filter((q) => (q.term ?? null)?.toLowerCase() === term?.toLowerCase());
  const asked = new Set(qas.map((q) => q.question));

  useEffect(() => {
    setError("");
    setOwn("");
  }, [term]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [qas.length, asking]);

  async function ask(question: string) {
    if (asking) return;
    setAsking(question);
    setError("");
    try {
      const qa = await api.ask(bookId, page.nodeId, term, question);
      setPage({ ...page, qa: [...(page.qa ?? []), qa] });
      setOwn("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAsking(null);
    }
  }

  async function open() {
    if (!term) return;
    setOpening(true);
    setError("");
    try {
      await onOpenAsPage(term);
    } catch (e) {
      setError((e as Error).message);
      setOpening(false);
    }
  }

  return (
    <>
      <div className="kp-head">
        <div className="text">
          <h2>{keyword ? keyword.term.charAt(0).toUpperCase() + keyword.term.slice(1) : "Explore"}</h2>
          <p>{keyword ? keyword.definition : "Tap a highlighted term to explore it, or ask about this page."}</p>
        </div>
        {onClose && (
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon.close />
          </button>
        )}
      </div>

      <div className="kp-body">
        {!keyword && page.keywords.length > 0 && (
          <div className="chips" style={{ marginBottom: 8 }}>
            {page.keywords.map((k) => (
              <button key={k.term} className="chip" onClick={() => onPickKeyword(k.term)}>{k.term}</button>
            ))}
          </div>
        )}
        {qas.map((q, i) => (
          <div key={i} className="qa">
            <div className="question">{q.question}</div>
            <div className="answer">{q.answer}</div>
          </div>
        ))}
        {asking && (
          <div className="qa" aria-live="polite">
            <div className="question">{asking}</div>
            <div className="writing"><span className="spinner" /> Thinking…</div>
          </div>
        )}
        {keyword?.questions
          .filter((q) => !asked.has(q) && q !== asking)
          .map((q) => (
            <button key={q} className="q" onClick={() => ask(q)} disabled={!!asking}>
              <span className="grow">{q}</span>
              <span aria-hidden="true">→</span>
            </button>
          ))}
        <form
          className="ask-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (own.trim()) ask(own.trim());
          }}
        >
          <label htmlFor="ask-own" className="sr-only">Ask your own question</label>
          <input id="ask-own" className="input compact" placeholder="Ask your own…" value={own} onChange={(e) => setOwn(e.target.value)} maxLength={400} autoComplete="off" />
          <button className="icon-btn solid" aria-label="Ask" disabled={!own.trim() || !!asking}>
            <Icon.send />
          </button>
        </form>
        {error && <ErrorBox error={error} />}
        <div ref={end} />
      </div>

      {keyword && (
        <div className="kp-foot">
          <button className="btn block" onClick={open} disabled={opening}>
            {opening && <span className="spinner" />}Open as a page
          </button>
        </div>
      )}
    </>
  );
}
