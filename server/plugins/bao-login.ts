import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

/**
 * Direct Bao Studio login for standalone edit.baobaooo.com entry.
 * Google variant: POST /api/bao-login-google {idToken} -> Worker /api/auth/google.
 * Forwards {email, password} server-side to the Bao Studio Worker
 * (POST /api/auth/login) and relays only {token, user} back to the browser,
 * which then stores the tv_token via baoStudioSession. Server-side proxy
 * avoids browser CORS against the Worker origin. Passwords/tokens are
 * never logged.
 */
function send(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 16_384) throw new Error("request body too large");
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid JSON body");
  return parsed as Record<string, unknown>;
}

export function baoLoginPlugin(): Plugin {
  return {
    name: "openchatcut-bao-login",
    configureServer(server) {
      server.middlewares.use("/api/bao-login", async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== "POST") { send(res, 405, { error: "method_not_allowed" }); return; }
        let body: Record<string, unknown>;
        try {
          body = await readJsonBody(req);
        } catch {
          send(res, 400, { error: "invalid_request" });
          return;
        }
        const email = String(body.email ?? "").trim().toLowerCase();
        const password = String(body.password ?? "");
        if (!email || !password) { send(res, 400, { error: "email_and_password_required" }); return; }
        const base = String(process.env.BAO_STUDIO_API_BASE ?? "").replace(/\/$/, "");
        if (!base || !/^https?:\/\//.test(base)) { send(res, 503, { error: "bao_studio_not_configured" }); return; }
        try {
          const upstream = await fetch(`${base}/api/auth/login`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email, password }),
            signal: AbortSignal.timeout(15_000),
          });
          const payload = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
          if (!upstream.ok || typeof payload.token !== "string" || !payload.token) {
            const message = typeof payload.error === "string" ? payload.error : "Đăng nhập thất bại";
            send(res, upstream.status === 401 ? 401 : 502, { error: message });
            return;
          }
          const user = (payload.user && typeof payload.user === "object")
            ? (payload.user as Record<string, unknown>)
            : null;
          send(res, 200, {
            token: payload.token,
            user: user ? { id: user.id, email: user.email, name: user.name } : undefined,
          });
        } catch {
          send(res, 502, { error: "bao_studio_unavailable" });
        }
      });
      server.middlewares.use("/api/bao-login-google", async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== "POST") { send(res, 405, { error: "method_not_allowed" }); return; }
        let body: Record<string, unknown>;
        try {
          body = await readJsonBody(req);
        } catch {
          send(res, 400, { error: "invalid_request" });
          return;
        }
        const idToken = String(body.idToken ?? "").trim();
        if (!idToken) { send(res, 400, { error: "idToken_required" }); return; }
        const base = String(process.env.BAO_STUDIO_API_BASE ?? "").replace(/\/$/, "");
        if (!base || !/^https?:\/\//.test(base)) { send(res, 503, { error: "bao_studio_not_configured" }); return; }
        try {
          const upstream = await fetch(`${base}/api/auth/google`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ idToken }),
            signal: AbortSignal.timeout(15_000),
          });
          const payload = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
          if (!upstream.ok || typeof payload.token !== "string" || !payload.token) {
            const message = typeof payload.error === "string" ? payload.error : "Đăng nhập Google thất bại";
            send(res, upstream.status === 401 ? 401 : 502, { error: message });
            return;
          }
          const user = (payload.user && typeof payload.user === "object")
            ? (payload.user as Record<string, unknown>)
            : null;
          send(res, 200, {
            token: payload.token,
            user: user ? { id: user.id, email: user.email, name: user.name } : undefined,
          });
        } catch {
          send(res, 502, { error: "bao_studio_unavailable" });
        }
      });
    },
  };
}
