import type { AgentToolSchema } from '../../tool-schema';

export const MG_CODE_TOOL_SCHEMAS: AgentToolSchema[] = [
  {
    name: 'submit_styled_video_render',
    description: 'Render the complete styled video timeline to MP4 and save it in My Media and Results. No frame range is needed. After this call use track_export with the returned renderId.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'create_styled_video_scenes',
    description: 'Create and place a complete sequence of illustrated scenes on an empty timeline using the selected 99 Style. Write short titles and captions in the user language. Choose an illustration per scene. After this call submit_render_job with format video and saveToMediaPool true, then track_export.',
    input_schema: {
      type: 'object',
      properties: {
        styleId: { type: 'string', description: 'The exact selected style ID from BAO_VIDEO_STYLE_SELECTION.' },
        scenes: {
          type: 'array', minItems: 1, maxItems: 12,
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Short scene heading.' },
              caption: { type: 'string', description: 'One short explanatory sentence.' },
              illustration: { type: 'string', enum: ['globe','conversation','people','document','compass','heart'] },
              seconds: { type: 'number', minimum: 1, maximum: 15 },
            },
            required: ['title','caption','illustration','seconds'],
          },
        },
      },
      required: ['styleId','scenes'],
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
