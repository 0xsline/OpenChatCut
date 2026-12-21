import type { AgentToolSchema } from '../../tool-schema';

export const EFFECT_TOOL_SCHEMAS: AgentToolSchema[] = [
  {
    name: 'manage_effects',
    description:
      'Use action=isolate_person for a single person on a solid background, including full-body motion. Whole local video (up to 120s, 2.07MP), new asset with original timing and primary audio. Cannot separate multiple people. Check feet, hair, hands and props. Sample the source first. If exact separation is out of reach, state limitations. Never crop moving limbs to hide artifacts. For other per-clip WebGL effects: Prefer browse_library followed by edit_item adds:[{type:"effect",targetItemId,assetId}]. action=list returns catalog; add/update/remove mutate the clip effect stack. Also covers LUT assetIds. For zoom/transitions use edit_item.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'update', 'remove', 'isolate_person'], description: 'What to do.' },
        sourceAssetId: { type: 'string', description: 'isolate_person only: source video asset id.' },
        personMode: { type: 'string', enum: ['body', 'portrait'], description: 'isolate_person: body (default) for full figures, portrait for a fast close-up draft.' },
        excludeAccessories: { type: 'boolean', description: 'Body model only: attempt to omit non-body items. May also remove accessories. Check the result.' },
        backgroundColor: { type: 'string', description: 'isolate_person only: background as #RRGGBB.' },
        targetItemId: { type: 'string', description: 'Clip id to affect (prefix ok). Required for add/update/remove. Must be a video or image clip.' },
        effectId: { type: 'string', description: 'update/remove: target effect instance id. Omit to target the first effect.' },
        assetId: { type: 'string', description: 'add: which effect, e.g. "builtin:fx-luma-key". Get ids from action="list" or browse_library.' },
        propertyOverrides: { type: 'object', description: 'add/update: sparse patch. Numeric properties use numbers; colors use RGB arrays in 0..1, e.g. {"color":[1,0,0]}. Omit for defaults.' },
      },
      required: ['action'],
    },
  },
];

export const EFFECT_TOOL_NAMES = new Set(EFFECT_TOOL_SCHEMAS.map((t) => t.name));
