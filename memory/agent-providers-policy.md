---
name: agent-providers-policy
description: Personal fork policy for Claude SDK, Antigravity ACP, Gemini media retention, and English-first i18n
metadata:
  type: project
---

In this personal fork (`barjuandavis/OpenChatCut`), Agent Model removes API-key inputs for Claude (`llm/anthropic`) and Google/Gemini (`llm/gemini`) and uses only official `@anthropic-ai/claude-agent-sdk` and `agy acp` (`@agentclientprotocol/sdk`), while keeping `GEMINI_API_KEY` and `@ai-sdk/google` for media and voice generation (`server/plugins/voice-ai-sdk.ts`).

Why: Decided by @barjuandavis on 2026-12-08 as the first fork update, with strict ToS compliance as a standing requirement; upstream merges back to `0xsline/OpenChatCut` are unlikely.

How to apply:
- Never collect, store, display, or proxy Anthropic or Google/Antigravity OAuth tokens or cookies in OpenChatCut; delegate auth 100% to the unmodified local `claude` SDK/CLI and `agy acp --login`.
- Spawn only unmodified `agy acp --stdio --sandbox` in a throwaway temp `cwd`; never pass `--dangerously-skip-permissions`, `--override_user_agent_name`, or `--cloud_code_endpoint`, and reject non-OpenChatCut ACP permission requests.
- Keep `claude-code` and `antigravity` strictly interactive single-user local turns routed through OpenChatCut's loopback MCP server (`mcp__openchatcut-builtin__*`) with server-enforced approval mode (`builtin-approval-mode.ts`).
- Do not remove `@ai-sdk/google` from `package.json` while `server/plugins/voice-ai-sdk.ts` uses `createGoogle`.
- Track full English-first i18n rework as an independent backlog item (issue #7); avoid introducing new Chinese UI copy in fork-authored code.
