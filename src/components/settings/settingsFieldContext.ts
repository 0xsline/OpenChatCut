import type { CodexSettingsController } from './useCodexSettings';
import type { CopilotSettingsController } from './useCopilotSettings';
import type { ClaudeCodeSettingsController } from './useClaudeCodeSettings';
import type { AntigravitySettingsController } from './useAntigravitySettings';
import type { KeyStatusResponse, SettingsField, StagedValues as Values } from './settingsSchema';

/** Field rendering shared context: server status + temporary storage + plain text switch + temporary storage/clear callback. */
export interface FieldCtx {
  status: KeyStatusResponse | null;
  values: Values;
  reveal: boolean;
  onStage: (field: SettingsField, raw: string) => void;
  onToggleClear: (field: SettingsField) => void;
  modelOptions: Record<string, readonly string[]>;
  onModelsDiscovered: (name: string, models: readonly string[]) => void;
  codex: CodexSettingsController;
  copilot: CopilotSettingsController;
  claudeCode: ClaudeCodeSettingsController;
  antigravity: AntigravitySettingsController;
  /** Re-read /api/keys and push the result to the agent runtime (used by connection-style pages after login/logout). */
  refreshStatus: () => Promise<void>;
  /** Show another settings page, addressed by its vendor key (e.g. 'local/asr'). */
  openPage: (route: string) => void;
}
