import type { AgentContext } from '../../src/agent/context.js';
import { EXPORT_VIDEO_TOOL_NAME } from '../../src/agent/tools/schemas/external-export-tools.js';
import { execAgentRuntimeTool } from '../../src/agent/tools/agent-runtime-tools.js';
import { execCaptionsTool } from '../../src/agent/tools/captions-tools.js';
import { CORE_DATA_TOOL_NAMES, execCoreDataTool } from '../../src/agent/tools/core-data-tools.js';
import { execMarkersTool } from '../../src/agent/tools/markers-tools.js';
import { execReadProjectTool } from '../../src/agent/tools/read-project-tools.js';
import { execScriptTool } from '../../src/agent/tools/script-tools.js';
import { execFindTranscript } from '../../src/agent/tools/transcript-find.js';
import { execReadTranscript } from '../../src/agent/tools/transcript-read.js';
import { execTimelineTool } from '../../src/agent/tools/timeline-tools.js';
import { execTrackTool } from '../../src/agent/tools/track-tools.js';
import { execWatermarkTool } from '../../src/agent/tools/watermark-tools.js';
import { execTimelineImportTool } from '../../src/agent/tools/timeline-import-tools.js';

type Args = Record<string, unknown>;

/**
 * edit_item and manage_effects validate against the GL catalogs, which import
 * shader sources with Vite's `?raw` suffix. Hosts that can resolve that — vite
 * dev, the desktop bundle (scripts/esbuild-raw-plugin.mjs) and the CLI
 * (cli/raw-hooks.mjs) — run them; a bare tsx host cannot load the module at all,
 * so the import stays lazy and only a real call pays for it. Same pattern as
 * src/agent/tools/shader-tools.ts.
 */
async function executeGlBackedTool(name: string, args: Args, ctx: AgentContext): Promise<unknown> {
  if (name === 'edit_item') {
    const { execEditItemTool } = await import('../../src/agent/tools/edit-item-tools.js');
    return execEditItemTool(name, args, ctx);
  }
  const { execEffectTool } = await import('../../src/agent/tools/effect-tools.js');
  return execEffectTool(name, args, ctx);
}

const CATALOG_TOOL_NAMES: Record<string, true> = {
  list_templates: true,
  search_templates: true,
  add_motion_graphic: true,
  list_audio: true,
  add_audio: true,
  browse_library: true,
};

const PATH_IMPORT_TOOL_NAMES: Record<string, true> = {
  import_asset: true,
  import_assets: true,
  import_folder: true,
};

/**
 * Catalog-driven tools. Loaded lazily for the same reason as the GL-backed pair:
 * core-tools pulls the template sandbox and the model client, which the desktop
 * server bundle has no other reason to carry until one of these is called.
 */
async function executeCatalogTool(name: string, args: Args, ctx: AgentContext): Promise<unknown> {
  if (name === 'list_audio' || name === 'add_audio') {
    const { execAudioAssetTool } = await import('../../src/agent/tools/audio-asset-tools.js');
    return execAudioAssetTool(name, args, ctx);
  }
  if (name === 'browse_library') {
    const { execLibraryTool } = await import('../../src/agent/tools/library-tools.js');
    return execLibraryTool(name, args, ctx);
  }
  const [{ execCoreTool }, { offlineExternalToolSchemas }] = await Promise.all([
    import('../../src/agent/tools/core-tools.js'),
    import('./offline-tools.js'),
  ]);
  return execCoreTool(name, args, ctx, offlineExternalToolSchemas());
}

/**
 * Execute only the dependency-closed tools reviewed for server-side EditorCore use.
 * This separate dispatch keeps GL, media, network, IndexedDB, generation, and
 * render modules out of the desktop server bundle.
 */
export async function executeOfflineTool(
  name: string,
  args: Args,
  ctx: AgentContext,
): Promise<unknown> {
  if (name === 'edit_item' || name === 'manage_effects') return executeGlBackedTool(name, args, ctx);
  if (CATALOG_TOOL_NAMES[name] === true) return executeCatalogTool(name, args, ctx);
  if (PATH_IMPORT_TOOL_NAMES[name] === true) {
    const { executeOfflinePathImport } = await import('./offline-path-import.js');
    return executeOfflinePathImport(name, args, ctx);
  }
  if (name === 'browse_local_media') {
    const [{ browseLocalMediaResult }, { browseLocalMedia }] = await Promise.all([
      import('../../src/agent/tools/agent-path-import-tools.js'),
      import('../agent-local-media.js'),
    ]);
    return browseLocalMediaResult(name, args, { browseLocalMedia });
  }
  if (name === 'read_local_text_file') {
    // The desktop IPC path may read any local file (the user picked it). An
    // external MCP agent has no such grant, so it needs the explicit allowlist;
    // otherwise this read tool would expose any .md/.json/.txt on the machine,
    // including credential files, with no approval prompt.
    const { agentImportRootsConfigured } = await import('../local-path-import.js');
    if (!agentImportRootsConfigured()) {
      return { error: 'read_local_text_file requires a local media folder (AGENT_IMPORT_ROOTS)', code: 'IMPORT_ROOTS_NOT_CONFIGURED' };
    }
    const [{ readLocalTextFileResult }, { readLocalTextFile }] = await Promise.all([
      import('../../src/agent/tools/local-text-tools.js'),
      import('../agent-local-text.js'),
    ]);
    return readLocalTextFileResult(args, { readLocalTextFile });
  }
  if (name === 'export_jianying_draft') {
    const { executeOfflineJianyingExport } = await import('./offline-jianying-export.js');
    return executeOfflineJianyingExport(name, args, ctx);
  }
  if (name === EXPORT_VIDEO_TOOL_NAME) {
    // Loaded lazily for the same reason as the others: the export pipeline pulls
    // Remotion, which the desktop server bundle has no reason to carry until a
    // headless external agent actually renders a video.
    const { executeOfflineExportVideo } = await import('./offline-export.js');
    return executeOfflineExportVideo(name, args, ctx);
  }
  if (name === 'read_agent_artifact') return execAgentRuntimeTool(name, args, ctx);
  if (CORE_DATA_TOOL_NAMES.has(name)) return execCoreDataTool(name, args, ctx);
  if (name === 'manage_timelines') return execTimelineTool(name, args, ctx);
  if (name === 'edit_track') return execTrackTool(name, args, ctx);
  if (name === 'read_script' || name === 'apply_script') return execScriptTool(name, args, ctx);
  if (name === 'read_captions' || name === 'edit_captions') return execCaptionsTool(name, args, ctx);
  if (name === 'update_watermark') return execWatermarkTool(name, args, ctx);
  if (name === 'manage_markers') return execMarkersTool(name, args, ctx);
  if (name === 'read_project') return execReadProjectTool(name, args, ctx);
  if (name === 'read_transcript') return execReadTranscript(args, ctx);
  if (name === 'find_transcript') return execFindTranscript(args, ctx);
  if (name === 'import_timeline') return execTimelineImportTool(name, args, ctx);
  return { error: `offline tool ${name} is not implemented` };
}
