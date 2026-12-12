// Cognito managed login with the OAuth 2.0 authorization-code + PKCE flow. No SDK needed.

export interface AppConfig {
  auth: "dev" | "cognito";
  region?: string;
  userPoolClientId?: string;
  cognitoDomain?: string; // https://<prefix>.auth.<region>.amazoncognito.com
}

interface Tokens {
  access: string;
  id: string;
  refresh?: string;
  expiresAt: number;
}

const TOKENS = "lb.tokens";
let config: AppConfig = { auth: "dev" };

export async function loadConfig(): Promise<AppConfig> {
  const r = await fetch("/config.json", { cache: "no-store" });
  config = (await r.json()) as AppConfig;
  return config;
}

const redirectUri = () => `${location.origin}/auth/callback`;
const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

function readTokens(): Tokens | null {
  try {
    return JSON.parse(localStorage.getItem(TOKENS) || "null");
  } catch {
    return null;
  }
}
function writeTokens(t: Tokens | null) {
  try {
    if (t) localStorage.setItem(TOKENS, JSON.stringify(t));
    else localStorage.removeItem(TOKENS);
  } catch {
    /* storage blocked */
  }
}

export async function login(): Promise<void> {
  const verifier = random(48);
  const state = random(16);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  sessionStorage.setItem("lb.pkce", JSON.stringify({ verifier, state, back: location.pathname }));
  const q = new URLSearchParams({
    response_type: "code",
    client_id: config.userPoolClientId!,
    redirect_uri: redirectUri(),
    scope: "openid email profile",
    code_challenge_method: "S256",
    code_challenge: challenge,
    state,
  });
  location.assign(`${config.cognitoDomain}/oauth2/authorize?${q}`);
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const r = await fetch(`${config.cognitoDomain}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.userPoolClientId!, ...body }),
  });
  if (!r.ok) throw new Error(`Sign-in failed (${r.status})`);
  const j = await r.json();
  return {
    access: j.access_token,
    id: j.id_token,
    refresh: j.refresh_token ?? body.refresh_token,
    expiresAt: Date.now() + j.expires_in * 1000,
  };
}

/** Finishes the redirect from Cognito. Returns the path to go back to. */
export async function handleCallback(): Promise<string> {
  const params = new URLSearchParams(location.search);
  const saved = JSON.parse(sessionStorage.getItem("lb.pkce") || "null");
  sessionStorage.removeItem("lb.pkce");
  if (!saved || params.get("state") !== saved.state || !params.get("code")) throw new Error("Sign-in was interrupted. Please try again.");
  writeTokens(
    await tokenRequest({ grant_type: "authorization_code", code: params.get("code")!, redirect_uri: redirectUri(), code_verifier: saved.verifier }),
  );
  return saved.back && saved.back !== "/auth/callback" ? saved.back : "/";
}

let refreshing: Promise<string | null> | null = null;

export async function getAccessToken(): Promise<string | null> {
  if (config.auth === "dev") return "dev";
  const t = readTokens();
  if (!t) return null;
  if (t.expiresAt - Date.now() > 60_000) return t.access;
  if (!t.refresh) return null;
  refreshing ??= tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh })
    .then((nt) => (writeTokens(nt), nt.access))
    .catch(() => (writeTokens(null), null))
    .finally(() => (refreshing = null));
  return refreshing;
}

export function currentUser(): { email: string; initials: string } | null {
  if (config.auth === "dev") return { email: "dev@localhost", initials: "DV" };
  const t = readTokens();
  if (!t) return null;
  try {
    const claims = JSON.parse(atob(t.id.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    const email: string = claims.email ?? "";
    const name: string = claims.name ?? email.split("@")[0] ?? "";
    const parts = name.split(/[\s._-]+/).filter(Boolean);
    const initials = ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase() || "?";
    return { email, initials };
  } catch {
    return { email: "", initials: "?" };
  }
}

export function logout() {
  writeTokens(null);
  if (config.auth === "dev") return location.assign("/");
  const q = new URLSearchParams({ client_id: config.userPoolClientId!, logout_uri: `${location.origin}/` });
  location.assign(`${config.cognitoDomain}/logout?${q}`);
}
