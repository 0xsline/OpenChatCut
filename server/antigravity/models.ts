import { methods } from '@agentclientprotocol/sdk';
import type {
  AntigravityAccountSummary,
  AntigravityAgentModel,
  AntigravityAgentModelsResponse,
  AntigravityAgentStatus,
} from '../../shared/antigravity-agent.ts';
import {
  extractSessionModels,
  isAuthRequiredError,
  withAntigravityAcpSession,
} from './acp-client.ts';

const PROBE_TIMEOUT_MS = 15_000;
const SUCCESS_TTL_MS = 10 * 60_000;
const FAILURE_TTL_MS = 30_000;

export const ANTIGRAVITY_NOT_SIGNED_IN_ERROR =
  'Antigravity CLI is not signed in. Run `agy acp --login` to authenticate.';

interface CacheEntry {
  readonly expires: number;
  readonly response: AntigravityAgentModelsResponse;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<AntigravityAgentModelsResponse>>();

function cacheKey(agyPath: string, version: string | null): string {
  return `${agyPath}\n${version ?? ''}`;
}

function firstAuthMethod(authMethods: readonly { id?: string; name?: string }[] | undefined): string | null {
  const first = authMethods?.[0];
  if (!first) return null;
  return first.id || first.name || null;
}

function activeAccountEmail(accounts: readonly { active?: boolean | null; email?: string | null }[] | undefined): string | null {
  if (!accounts?.length) return null;
  const active = accounts.find((account) => account.active) ?? accounts[0];
  return typeof active?.email === 'string' && active.email ? active.email : null;
}

/**
 * Probes `agy acp --stdio --sandbox` via ACP `initialize` + `auth/status` or
 * `session/new` to determine version and sign-in state without touching or
 * reading any OAuth tokens or cookies.
 */
export async function probeAntigravityStatus(
  agyPath: string,
  cliVersion: string | null,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<AntigravityAgentStatus> {
  try {
    return await withAntigravityAcpSession(agyPath, { timeoutMs }, async ({ agent, initializeResponse, cwd }) => {
      const version = initializeResponse.agentInfo?.version ?? cliVersion;
      const defaultAuthMethod = firstAuthMethod(initializeResponse.authMethods);

      if (initializeResponse.agentCapabilities?.auth) {
        try {
          const authStatus = await agent.request(methods.agent.auth.status, {});
          if (authStatus.state === 'unauthenticated') {
            const account: AntigravityAccountSummary = {
              loggedIn: false,
              email: activeAccountEmail(authStatus.accounts),
              authMethod: defaultAuthMethod,
            };
            return { installed: true, version, account };
          }
          if (authStatus.state === 'authenticated' || authStatus.state === 'not_required') {
            const account: AntigravityAccountSummary = {
              loggedIn: true,
              email: activeAccountEmail(authStatus.accounts),
              authMethod: defaultAuthMethod,
            };
            return { installed: true, version, account };
          }
        } catch {
          // Fall through to session/new probe when auth/status is unsupported.
        }
      }

      try {
        const session = await agent.request(methods.agent.session.new, {
          cwd,
          mcpServers: [],
        });
        const extracted = extractSessionModels(session);
        if (extracted.models.length > 0) {
          cache.set(cacheKey(agyPath, version), {
            expires: Date.now() + SUCCESS_TTL_MS,
            response: { models: extracted.models },
          });
        }
        if (initializeResponse.agentCapabilities?.sessionCapabilities?.close) {
          await agent.request(methods.agent.session.close, { sessionId: session.sessionId }).catch(() => {});
        }
        return {
          installed: true,
          version,
          account: { loggedIn: true, email: null, authMethod: defaultAuthMethod },
        };
      } catch (error) {
        if (isAuthRequiredError(error)) {
          return {
            installed: true,
            version,
            account: { loggedIn: false, email: null, authMethod: defaultAuthMethod },
          };
        }
        const message = error instanceof Error ? error.message : 'Could not probe Antigravity sign-in status.';
        return { installed: true, version, account: null, error: message };
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not connect to Antigravity ACP server.';
    return { installed: true, version: cliVersion, account: null, error: message };
  }
}

async function requestAntigravityModels(
  agyPath: string,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<AntigravityAgentModelsResponse> {
  try {
    return await withAntigravityAcpSession(agyPath, { timeoutMs }, async ({ agent, initializeResponse, cwd }) => {
      try {
        const session = await agent.request(methods.agent.session.new, {
          cwd,
          mcpServers: [],
        });
        const extracted = extractSessionModels(session);
        if (initializeResponse.agentCapabilities?.sessionCapabilities?.close) {
          await agent.request(methods.agent.session.close, { sessionId: session.sessionId }).catch(() => {});
        }
        return { models: extracted.models };
      } catch (error) {
        if (isAuthRequiredError(error)) {
          return { models: [], error: ANTIGRAVITY_NOT_SIGNED_IN_ERROR };
        }
        const message = error instanceof Error ? error.message : 'Could not list Antigravity models.';
        return { models: [], error: message };
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not list Antigravity models.';
    return { models: [], error: message };
  }
}

/**
 * Lists models exposed by the local Antigravity ACP server with TTL caching
 * and inflight request deduplication.
 */
export async function listAntigravityModels(
  agyPath: string,
  version: string | null,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<AntigravityAgentModelsResponse> {
  const key = cacheKey(agyPath, version);
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.response;
  let pending = inflight.get(key);
  if (!pending) {
    pending = requestAntigravityModels(agyPath, timeoutMs)
      .then((response) => {
        const ttl = !response.error && response.models.length > 0 ? SUCCESS_TTL_MS : FAILURE_TTL_MS;
        cache.set(key, { expires: Date.now() + ttl, response });
        return response;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return await pending;
}

export function clearAntigravityModelCache(): void {
  cache.clear();
}

export type { AntigravityAgentModel };
