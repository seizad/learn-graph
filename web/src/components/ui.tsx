import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { currentUser, logout } from "../auth";

const svg = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export const Icon = {
  back: () => <svg {...svg}><path d="M15 18l-6-6 6-6" /></svg>,
  plus: () => <svg {...svg} width={20} height={20}><path d="M12 5v14M5 12h14" /></svg>,
  send: () => <svg {...svg} width={20} height={20}><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  close: () => <svg {...svg} width={20} height={20}><path d="M6 6l12 12M18 6L6 18" /></svg>,
  chat: () => <svg {...svg} width={18} height={18}><path d="M4 5h16v11H9l-5 4z" /></svg>,
  more: () => <svg {...svg} width={20} height={20}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>,
  list: () => <svg {...svg} width={20} height={20}><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>,
};

export function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="icon-btn" aria-label={label}>
      <Icon.back />
    </Link>
  );
}

/** Small popover menu, closes on outside click / Escape. */
export function Menu({ button, children, label }: { button: ReactNode; children: ReactNode; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", click);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <span onClick={() => setOpen((o) => !o)} aria-label={label} aria-expanded={open}>
        {button}
      </span>
      {open && <div className="menu-pop" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

export function AccountMenu() {
  const user = currentUser();
  return (
    <Menu label="Account" button={<button className="account-btn" aria-label="Account">{user?.initials ?? "?"}</button>}>
      {user?.email && <div className="who">{user.email}</div>}
      <button onClick={logout}>Sign out</button>
    </Menu>
  );
}

/** Bottom sheet for phone layouts. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <>
      <div className="overlay" onClick={onClose} aria-hidden="true" />
      <section className="sheet" role="dialog" aria-modal="true" aria-label={label}>
        <div className="grabber" />
        {children}
      </section>
    </>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      {error}{" "}
      {onRetry && (
        <button className="btn ghost small" onClick={onRetry} style={{ color: "inherit" }}>
          Try again
        </button>
      )}
    </div>
  );
}
