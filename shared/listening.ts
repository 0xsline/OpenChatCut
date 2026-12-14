export const MAX_MEDIA_AUDIO_SECONDS = 12;
export const listenTool = {
  name: 'listen_media',
  description: [
    'Listen to a short interval of original sound (assetId or placed itemId at source speed) or the actual edited mix (timelineId="active" or a timeline ID).',
    'Use absolute source or timeline seconds respectively. Only request sound when necessary. Prefer existing transcripts for exact words.',
    'Up to 12s per call. Continue with fromSeconds=nextStart and the same end. A transcript or missing attachment is not listening evidence.',
  ].join(' '),
  inputSchema: { type: 'object' as const, additionalProperties: false, properties: {
    assetId: { type: 'string', description: 'Local video or audio asset. Omit other IDs.' },
    itemId: { type: 'string', description: 'Restrict to the placed clip’s visible source window.' },
    timelineId: { type: 'string', description: 'Draft mix, or containing timeline for itemId.' },
    fromSeconds: { type: 'number', minimum: 0, description: 'Inclusive. Defaults to the beginning.' },
    toSeconds: { type: 'number', exclusiveMinimum: 0, description: 'Exclusive. Defaults to the end.' },
  } },
};

export interface MediaRequest {
  assetId?: string;
  itemId?: string;
  timelineId?: string;
  fromSeconds: number;
  toSeconds?: number;
}

export function parseMediaRequest(args: Record<string, unknown>): MediaRequest {
  const { assetId, itemId, timelineId, fromSeconds = 0, toSeconds } = args;
  if (![assetId, itemId, timelineId].some(Boolean) || (assetId && (itemId || timelineId))
    || [assetId, itemId, timelineId].some(id => id !== undefined &&
      (typeof id !== 'string' || !id.trim() || id.length > 256))
    || Object.keys(args).some(key => !Object.hasOwn(listenTool.inputSchema.properties, key))) {
    throw Error('Choose a local asset, placed clip or timeline. Paths are not accepted.');
  }
  if (typeof fromSeconds !== 'number' || !Number.isFinite(fromSeconds) || fromSeconds < 0
    || (toSeconds !== undefined && (typeof toSeconds !== 'number' || !Number.isFinite(toSeconds) || toSeconds <= fromSeconds))) {
    throw Error('Use a positive interval in seconds.');
  }
  return { assetId, itemId, timelineId, fromSeconds, toSeconds } as MediaRequest;
}

export function mediaPage(request: MediaRequest, lowerMs: number, upperMs: number) {
  const startMs = Math.max(lowerMs, Math.round(request.fromSeconds * 1000));
  const limit = Math.min(upperMs, request.toSeconds === undefined ? upperMs : Math.round(request.toSeconds * 1000));
  if (![lowerMs, upperMs, startMs, limit].every(Number.isSafeInteger) || lowerMs < 0 || limit <= startMs) {
    throw Error('No usable sound in that interval.');
  }
  const endMs = Math.min(limit, startMs + MAX_MEDIA_AUDIO_SECONDS * 1000);
  return { startMs, endMs, nextStart: endMs < limit ? endMs / 1000 : undefined };
}

export function mediaDisplayName(name: string, args: unknown): string {
  return (name === 'view_asset_frames' || name === 'view_timeline_frames')
    && args && typeof args === 'object' && 'audioReadTicket' in args ? 'listen_media' : name;
}

export function publicToolArgs(value: unknown): unknown {
  if (!value || typeof value !== 'object' || !('audioReadTicket' in value)) return value;
  const { audioReadTicket: _ticket, ...args } = value;
  return args;
}

export function mediaReceiptLabel(result?: Record<string, unknown>): string {
  if (!result || typeof result.start !== 'number' || typeof result.end !== 'number') return '';
  const { targetName, start, end, audioDurationSeconds, nextStart } = result;
  return [typeof targetName === 'string' ? targetName : '', `${start}–${end} s`,
    typeof audioDurationSeconds === 'number' && audioDurationSeconds ? `🎧 ${+audioDurationSeconds.toFixed(3)} s` : '',
    result.gaps ? '⚠' : '', typeof nextStart === 'number' ? `→ ${+nextStart.toFixed(3)} s` : '',
  ].filter(Boolean).join(' · ');
}
