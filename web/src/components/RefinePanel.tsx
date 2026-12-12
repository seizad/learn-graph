import { useEffect, useRef, useState } from "react";
import { api, type Book } from "../api";
import { setBook } from "../store";
import { ErrorBox, Icon } from "./ui";

/** "Refine" chat: ask for changes, review the proposed diff, apply or discard. */
export default function RefinePanel({ book, onClose }: { book: Book; onClose?: () => void }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<"" | "send" | "apply" | "discard">("");
  const [pendingText, setPendingText] = useState("");
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const proposal = book.pendingProposal;

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [book.refineLog.length, proposal?.id, pendingText]);

  async function run(kind: "send" | "apply" | "discard", fn: () => Promise<Book>) {
    setBusy(kind);
    setError("");
    try {
      setBook(await fn());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy("");
      setPendingText("");
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = msg.trim();
    if (!text || busy) return;
    setMsg("");
    setPendingText(text);
    const ok = await run("send", () => api.refine(book.id, text));
    if (!ok) setMsg(text);
  }

  // The latest user message belongs to the pending proposal; show earlier turns as history.
  const log = book.refineLog;

  return (
    <>
      <div className="aside-title" style={{ display: "flex", alignItems: "center" }}>
        <span style={{ flex: 1 }}>Refine</span>
        {onClose && (
          <button className="icon-btn" aria-label="Close" onClick={onClose} style={{ margin: "-10px -10px -10px 0" }}>
            <Icon.close />
          </button>
        )}
      </div>
      <div className="chat" aria-live="polite">
        {log.length === 0 && !pendingText && (
          <p className="chat-hint" style={{ margin: 0 }}>
            Tell me how to change this book. For example: “Add something on investing”, “Skip the history”, or “Go deeper on chapter 2”.
          </p>
        )}
        {log.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="bubble-user">{m.text}</div>
          ) : (
            <div key={i} className="bubble-bot past">{m.text}</div>
          ),
        )}
        {pendingText && <div className="bubble-user">{pendingText}</div>}
        {busy === "send" && (
          <div className="bubble-bot past" style={{ flexDirection: "row", alignItems: "center" }}>
            <span className="spinner" /> Reworking the contents…
          </div>
        )}
        {proposal && (
          <div className="bubble-bot">
            {proposal.reply && <div>{proposal.reply}</div>}
            {proposal.changes.map((c, i) => (
              <div key={i} className={`change ${c.kind}`}>
                <span className="sign" aria-hidden="true">{c.kind === "add" ? "+" : c.kind === "remove" ? "−" : "~"}</span>
                <span className="sr-only">{c.kind === "add" ? "Add" : c.kind === "remove" ? "Remove" : "Rename"}</span>
                <span className="label">{c.label}</span>
              </div>
            ))}
            <div className="chat-actions">
              <button className="btn small" disabled={!!busy} onClick={() => run("apply", () => api.applyRefine(book.id))}>
                {busy === "apply" && <span className="spinner" />}Apply
              </button>
              <button className="btn ghost small" disabled={!!busy} onClick={() => run("discard", () => api.discardRefine(book.id))}>
                Discard
              </button>
            </div>
          </div>
        )}
        {error && <ErrorBox error={error} />}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={send}>
        <label htmlFor="refine-input" className="sr-only">Change this book</label>
        <input id="refine-input" className="input" placeholder="Change this book…" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} autoComplete="off" />
        <button className="icon-btn solid" aria-label="Send" disabled={!msg.trim() || !!busy}>
          {busy === "send" ? <span className="spinner" /> : <Icon.send />}
        </button>
      </form>
    </>
  );
}
