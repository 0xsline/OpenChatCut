import type { IncomingMessage } from 'node:http';
import type { Plugin } from 'vite';
import { getKey, type KeyName } from '../keystore.ts';
import {
  llmProviderPreset,
  protocolForProvider,
  type LlmProvider,
} from '../../shared/llm-providers.ts';
import { resolveLlmProviderConfig } from '../llm-config.ts';
import { xaiOauthAccessToken } from '../xai-oauth-session.ts';
import { proxyMiddleware } from '../proxy.ts';

export const PLATFORM_AGENT_PROVIDER: LlmProvider = 'openrouter';
export const PLATFORM_AGENT_MODEL = 'mistralai/mistral-nemo';

function keyReader(name: string): string {
  return getKey(name as KeyName);
}

export function llmProviderForRequest(req?: IncomingMessage): LlmProvider {
  // Bao Studio's Agent policy is platform-managed for admins and customers.
  // Never trust a browser-supplied provider header or a tenant's saved model.
  void req;
  return PLATFORM_AGENT_PROVIDER;
}

export function enforcePlatformAgentModel(body: Buffer): Buffer {
  const parsed = JSON.parse(body.toString('utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('invalid_llm_request');
  }
  return Buffer.from(JSON.stringify({ ...(parsed as Record<string, unknown>), model: PLATFORM_AGENT_MODEL }));
}

export function llmTarget(req?: IncomingMessage): string {
  return resolveLlmProviderConfig(llmProviderForRequest(req), keyReader).baseUrl;
}

export function llmHeaders(req?: IncomingMessage): Record<string, string> {
  const config = resolveLlmProviderConfig(llmProviderForRequest(req), keyReader);
  if (config.provider === 'xai-oauth') {
    // OAuth requests only trust the active in-memory session. API-key accounts
    // use the separate xai provider and LLM_XAI_API_KEY slot.
    const token = xaiOauthAccessToken();
    return token ? { authorization: `Bearer ${token}` } : {};
  }
  if (!config.apiKey) return {};
  const protocol = protocolForProvider(config.provider);
  if (protocol === 'anthropic') return { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' };
  if (protocol === 'google') return { 'x-goog-api-key': config.apiKey };
  return { authorization: `Bearer ${config.apiKey}` };
}

export function llmErrorMessage(status: number, req?: IncomingMessage): string {
  const provider = llmProviderForRequest(req);
  const label = llmProviderPreset(provider).label;
  if (provider === 'xai-oauth' && (status === 401 || status === 403)) {
    return status === 403
      ? 'xAI 拒绝了订阅会话的 API 访问（当前订阅档位可能未开放）。可升级订阅，或改在“设置 → Agent 模型 → xAI Grok”页配置 API Key 使用。'
      : 'xAI 订阅会话已失效。请在终端运行 grok login 重新登录，然后在“设置 → Agent 模型 → xAI Grok (订阅登录)”页点击导入。';
  }
  if (status === 401 || status === 403) {
    if (provider === PLATFORM_AGENT_PROVIDER) return 'Bao Studio chưa xác thực được dịch vụ Agent. Vui lòng thử lại sau hoặc liên hệ hỗ trợ.';
    return `${label} 认证失败。请在“设置 → Agent 模型”中检查 API Key。`;
  }
  if (status === 402 && provider === PLATFORM_AGENT_PROVIDER) {
    return 'Dịch vụ Agent của Bao Studio hiện thiếu hạn mức khả dụng. Vui lòng thử lại sau hoặc liên hệ hỗ trợ.';
  }
  if (status === 402) {
    return `${label} 账户余额或额度不足（HTTP 402）。免费模型通常不需要充值；也可以在本次对话的模型列表中切换到免费模型。`;
  }
  if (status === 429 && provider === PLATFORM_AGENT_PROVIDER) {
    return 'Mistral Nemo đang bị giới hạn tốc độ. Vui lòng chờ một lúc rồi thử lại.';
  }
  if (status === 429) {
    return `${label} 当前模型或上游服务正在限流（HTTP 429），不一定是账户余额不足。请稍后重试，或在本次对话的模型列表中换一个模型。`;
  }
  if (status === 404) {
    if (provider === PLATFORM_AGENT_PROVIDER) return 'Model Agent của Bao Studio tạm thời không khả dụng. Vui lòng thử lại sau.';
    return `${label} 的接口或模型不存在。请检查 Base URL 和模型名称。`;
  }
  if (status >= 500) {
    return `${label} 服务暂时不可用（HTTP ${status}）。请稍后重试或切换模型。`;
  }
  return `${label} 请求失败（HTTP ${status}）。请检查“设置 → Agent 模型”中的连接配置。`;
}

/** One dynamic proxy implementation shared by Vite dev and Electron production. */
export function llmProxyPlugin(): Plugin {
  return {
    name: 'openchatcut-llm-proxy',
    configureServer(server) {
      server.middlewares.use('/llm', (req, res, next) => {
        try {
          llmProviderForRequest(req);
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Unsupported LLM provider' } }));
          return;
        }
        next();
      });
      server.middlewares.use('/llm', proxyMiddleware({
        target: llmTarget,
        headers: llmHeaders,
        transformRequestBody: enforcePlatformAgentModel,
        forceJsonContentType: true,
        errorMessage: llmErrorMessage,
      }));
    },
  };
}
