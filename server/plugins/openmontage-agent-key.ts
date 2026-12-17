import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { getKey } from "../keystore.ts";
import { trustedEditorRequest } from "../editor-auth.ts";

const BACKLOT = "https://montage.baobaooo.com";

function send(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

/** Link the already configured OpenRouter key to the authenticated Bao user's Backlot vault.
 * The key stays server-side and is never returned to the browser or written to logs. */
export function openMontageAgentKeyPlugin(): Plugin {
  return {
    name: "openchatcut-openmontage-agent-key",
    configureServer(server) {
      server.middlewares.use("/api/openmontage/provider-key-sync", async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== "POST") { send(res, 405, { error: "method_not_allowed" }); return; }
        if (!trustedEditorRequest(req, true)) { send(res, 403, { error: "invalid_request_origin" }); return; }
        const authorization = req.headers.authorization;
        const forwardedSession = req.headers["x-bao-studio-session"];
        const rawBearer = typeof authorization === "string"
          ? authorization.match(/^Bearer\s+(.+)$/i)?.[1]
          : typeof forwardedSession === "string" ? forwardedSession : "";
        const bearer = rawBearer?.trim() || (req as IncomingMessage & { baoTenant?: { token?: string } }).baoTenant?.token?.trim() || "";
        if (!bearer) {
          req.resume(); send(res, 401, { error: "bao_session_required" }); return;
        }
        const apiKey = getKey("LLM_OPENROUTER_API_KEY");
        if (!apiKey) { req.resume(); send(res, 409, { error: "openrouter_key_not_configured_in_settings" }); return; }
        req.resume();
        try {
          const upstream = await fetch(`${BACKLOT}/api/agent/provider-key?provider=openrouter`, {
            method: "PUT",
            headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
            body: JSON.stringify({ provider: "openrouter", api_key: apiKey }),
            signal: AbortSignal.timeout(15000),
          });
          if (!upstream.ok) { send(res, upstream.status === 401 || upstream.status === 403 ? upstream.status : 502, { error: "openmontage_key_sync_failed" }); return; }
          send(res, 200, { saved: true });
        } catch {
          send(res, 502, { error: "openmontage_unavailable" });
        }
      });
    },
  };
}
