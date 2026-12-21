import type { AgentToolSchema } from '../../tool-schema';

export const RUN_SKILL_SCRIPT_TOOL_NAMES = new Set(['run_skill_script']);

export const RUN_SKILL_SCRIPT_TOOL_SCHEMAS: AgentToolSchema[] = [
  {
    name: 'run_skill_script',
    description: '桌面端逐次请求用户确认，运行已安装技能内的脚本。仅支持 bash/sh、node、python3/python 与对应的脚本文件，或 ffmpeg/ffprobe -version。脚本具有本机用户权限，拒绝后不要重试。默认超时 60s，上限 120s，输出最多 512KB。',
    input_schema: {
      type: 'object',
      properties: {
        skill: { type: 'string', description: '技能 slug（load_skill 返回的 skill 字段）' },
        command: { type: 'string', description: '命令（首个词必须是白名单内可执行文件），如 bash scripts/check-deps.sh 或 node scripts/render.mjs' },
        timeout: { type: 'number', description: '可选：超时毫秒，默认 60000，上限 120000' },
      },
      required: ['skill', 'command'],
    },
  },
];
