import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, useNavigate } from "react-router-dom";
import { getAccessToken, handleCallback, loadConfig, login } from "./auth";
import Library from "./pages/Library";
import Contents from "./pages/Contents";
import Reader from "./pages/Reader";
import { ErrorBox } from "./components/ui";
import "./styles.css";

function Callback() {
  const nav = useNavigate();
  const [error, setError] = useState("");
  useEffect(() => {
    handleCallback()
      .then((back) => nav(back, { replace: true }))
      .catch((e) => setError(e.message));
  }, [nav]);
  return (
    <div style={{ padding: 40, display: "flex", flexDirection: "column", gap: 16, maxWidth: 480 }}>
      {error ? (
        <>
          <ErrorBox error={error} />
          <button className="btn" onClick={() => login()}>Sign in</button>
        </>
      ) : (
        <div className="writing"><span className="spinner" /> Signing you in…</div>
      )}
    </div>
  );
}

function Gate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    getAccessToken().then((t) => (t ? setReady(true) : login()));
  }, []);
  return ready ? <>{children}</> : null;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/auth/callback" element={<Callback />} />
        <Route path="/" element={<Gate><Library /></Gate>} />
        <Route path="/b/:bookId" element={<Gate><Contents /></Gate>} />
        <Route path="/b/:bookId/n/:nodeId" element={<Gate><Reader /></Gate>} />
        <Route path="*" element={<Gate><Library /></Gate>} />
      </Routes>
    </BrowserRouter>
  );
}

loadConfig().then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
