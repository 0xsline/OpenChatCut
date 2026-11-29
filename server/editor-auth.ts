import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { TLSSocket } from 'node:tls';
import type { EditorBootstrapInfo } from '../shared/editor-auth-transport.ts';
import { isLoopbackAddress } from './loopback-address.ts';
import { loadOrCreateMcpToken } from './mcp-token.ts';
import { runtimeProfile } from './runtime-profile.ts';

export const EDITOR_BOOTSTRAP_HEADER = 'x-openchatcut-editor-bootstrap';

/** Lazy so tests and the env override never touch the filesystem. */
let persistentMcpToken: string | undefined;

function resolvePersistentMcpToken(): string {
  if (persistentMcpToken === undefined) {
    const profile = runtimeProfile();
    const result = loadOrCreateMcpToken(
      profile.mode === 'isolated-dev' ? { profileId: profile.id } : {},
    );
    if (!result.persisted) {
      // The MCP guide promises a stable token; when the filesystem breaks that
      // promise the user deserves one line saying so and how to pin it.
      console.warn('[mcp] token could not be persisted and will change on restart; set OPENCHATCUT_MCP_TOKEN to pin it');
    }
    persistentMcpToken = result.token;
  }
  return persistentMcpToken;
}
const LOCAL_EDITOR_HOSTS: Readonly<Record<string, true>> = {
  localhost: true,
  '127.0.0.1': true,
  '[::1]': true,
};

export function externalMcpToken(): string {
  return process.env.OPENCHATCUT_MCP_TOKEN?.trim() || resolvePersistentMcpToken();
}

function secretMatches(actual: string | undefined, expected: string): boolean {
  if (!actual) return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function externalMcpAuthorized(req: IncomingMessage): boolean {
  return secretMatches(req.headers.authorization, `Bearer ${externalMcpToken()}`);
}

export function headerValue(req: IncomingMessage, name: string): string | null {
  const value = req.headers[name];
  return typeof value === 'string' && value ? value : null;
}

export function configuredEditorOrigin(): string | null {
  const configured = process.env.OPENCHATCUT_EDITOR_URL?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function requestEditorOrigin(req: IncomingMessage): string | null {
  const host = headerValue(req, 'host');
  if (!host || /[/\\@?#,\s]/.test(host)) return null;
  const configured = process.env.OPENCHATCUT_EDITOR_URL?.trim();
  const expected = configuredEditorOrigin();
  if (configured && !expected) return null;
  // In production the editor UI can be embedded by a separate Bao Studio
  // shell. The reverse proxy's Host is the editor service host, while the
  // browser Origin is the configured parent shell origin. Validate the exact
  // configured origin below instead of requiring Host and Origin to match.
  if (expected) return expected;
  const protocol = expected
    ? new URL(expected).protocol
    : req.socket instanceof TLSSocket ? 'https:' : 'http:';
  try {
    const actual = new URL(`${protocol}//${host}`);
    if (expected) return actual.origin === expected ? expected : null;
    return LOCAL_EDITOR_HOSTS[actual.hostname.toLowerCase()] === true ? actual.origin : null;
  } catch {
    return null;
  }
}

export function trustedEditorRequest(req: IncomingMessage, requireOrigin: boolean): boolean {
  if (!isLoopbackAddress(req.socket.remoteAddress)) return false;
  const expected = requestEditorOrigin(req);
  if (!expected) return false;
  const fetchSite = headerValue(req, 'sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') return false;
  const origin = headerValue(req, 'origin');
  if (!origin) return !requireOrigin;
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin) return false;
    if (origin === expected) return true;
    // Same-origin iframe requests use the editor host, not the shell origin.
    const host = headerValue(req, 'host');
    const expectedProtocol = new URL(expected).protocol;
    return fetchSite === 'same-origin' && host !== null
      && parsed.host.toLowerCase() === host.toLowerCase()
      && parsed.protocol === expectedProtocol;
  } catch {
    return false;
  }
}

/** Editor-capable endpoints (uploads, model packs, external-agent bridge) are
 *  authorized purely by the loopback + Origin request shape: any page served
 *  from the local editor may call them. No credential handshake is needed. */
export function editorCredentialAuthorized(req: IncomingMessage, requireOrigin: boolean): boolean {
  return trustedEditorRequest(req, requireOrigin);
}

export function editorBootstrapPayload(): EditorBootstrapInfo {
  return { mcpToken: externalMcpToken() };
}
