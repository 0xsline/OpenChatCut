import type { AgentToolSchema } from '../../tool-schema';

export const MG_CODE_TOOL_SCHEMAS: AgentToolSchema[] = [
  {
    name: 'submit_styled_video_render',
    description: 'Render the supplied selected-style scene plan to a local MP4 and save it in My Media and Results. This does not read or change the project timeline. No GPU or paid video provider is used.',
    input_schema: {
      type: 'object',
      properties: {
        styleId: { type: 'string', description: 'The exact selected style ID.' },
        sourceGroup: { type: 'string', description: 'The source style group returned by create_styled_video_scenes; pass it unchanged.' },
        durationSeconds: { type: 'number', minimum: 1, maximum: 180, description: 'Exact target duration. The scene durations must sum to this value.' },
        scenes: {
          type: 'array', minItems: 1, maxItems: 12,
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', maxLength: 65 },
              caption: { type: 'string', maxLength: 125 },
              visualDirection: { type: 'string', maxLength: 180, description: 'Specific subject action, composition and style-specific marks for this shot.' },
              narration: { type: 'string', maxLength: 220, description: 'Narration spoken during this scene in the requested language.' },
              language: { type: 'string', enum: ['vi','en','zh','ja','ko','es','fr','de'], description: 'Narration language code; default vi.' },
              soundCue: { type: 'string', maxLength: 100, description: 'Optional tactile sound cue, described for local synthesis.' },
              illustration: { type: 'string', enum: ['globe','conversation','people','document','compass','heart','airplane','passport','suitcase','rings','map_pin','home','phone','calendar','checklist','handshake','envelope','coin','family','certificate','ticket','bridge','clock','book','flower','shield','camera','train','courthouse','lightbulb','chart'] },
              seconds: { type: 'number', minimum: 1, maximum: 15 },
            },
            required: ['title','caption','visualDirection','narration','illustration','seconds'],
          },
        },
      },
      required: ['styleId','durationSeconds','scenes'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_styled_video_scenes',
    description: 'Create a narrated storyboard for the exact selected style and source group. Include a clear visualDirection, narration, illustration and exact scene duration, then submit that same styleId, sourceGroup and scene plan to the local renderer.',
    input_schema: {
      type: 'object',
      properties: {
        styleId: { type: 'string', description: 'The exact selected style ID from BAO_VIDEO_STYLE_SELECTION.' },
        sourceGroup: { type: 'string', description: 'The source group for the selected style, when it is returned by the scene planner.' },
        durationSeconds: { type: 'number', minimum: 1, maximum: 180, description: 'Exact requested total video duration in seconds.' },
        scenes: {
          type: 'array', minItems: 1, maxItems: 12,
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Short scene heading.' },
              caption: { type: 'string', description: 'One short explanatory sentence.' },
              visualDirection: { type: 'string', description: 'Specific visible action, composition and style-specific marks.' },
              narration: { type: 'string', description: 'One short narration sentence in the requested language.' },
              language: { type: 'string', enum: ['vi','en','zh','ja','ko','es','fr','de'], description: 'Narration language code; default vi.' },
              soundCue: { type: 'string', description: 'Optional short local sound cue.' },
              illustration: { type: 'string', enum: ['globe','conversation','people','document','compass','heart','airplane','passport','suitcase','rings','map_pin','home','phone','calendar','checklist','handshake','envelope','coin','family','certificate','ticket','bridge','clock','book','flower','shield','camera','train','courthouse','lightbulb','chart'] },
              seconds: { type: 'number', minimum: 1, maximum: 15 },
            },
            required: ['title','caption','visualDirection','narration','illustration','seconds'],
          },
        },
      },
      required: ['styleId','durationSeconds','scenes'],
    },
  },
  {
    name: 'create_motion_graphic_from_code',
    description: [
      'Create a new Motion Graphic asset from inline React/JSX code.',
      'Required: code, name, width, height. Duration via durationInFrames or durationInSeconds.',
      'The COMPLETE JSX must be in this single call — no declare-first-fill-later; a call without code is rejected.',
      'Code must pass the local MG sandbox (same as edit_asset). Does not auto-place on the timeline —',
      'use edit_item / add_motion_graphic / manage_media_pool to place after.',
    ].join(' '),
    input_schema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Complete pure-JavaScript JSX component. Must include a top-level declaration such as const Scene = ({ item }) => { const frame = useCurrentFrame(); const rootStyle = { position: \"absolute\", inset: 0, backgroundColor: \"transparent\" }; return <div style={rootStyle}>...</div>; }; (component name may vary). No import/export/TypeScript. Do not send only a function body.' },
        name: { type: 'string', description: 'Asset display name.' },
        width: { type: 'number', description: 'Natural box width in pixels.' },
        height: { type: 'number', description: 'Natural box height in pixels.' },
        durationInFrames: {
          type: 'number',
          description: 'Duration in timeline frames (mutually exclusive with durationInSeconds).',
        },
        durationInSeconds: {
          type: 'number',
          description: 'Duration in seconds (mutually exclusive with durationInFrames).',
        },
        description: { type: 'string', description: 'Optional human description (stored in props).' },
        properties: {
          type: 'array',
          description: 'Editable props: { key, label?, type?, defaultValue }[].',
          items: {},
        },
        projectId: { type: 'string', description: 'Ignored; the active project is used.' },
      },
      required: ['code', 'name', 'width', 'height'],
    },
  },
];

export const MG_CODE_TOOL_NAMES = new Set(MG_CODE_TOOL_SCHEMAS.map((t) => t.name));
