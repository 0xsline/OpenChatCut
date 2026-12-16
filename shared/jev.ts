// Only public switches cross the settings boundary. The provider key stays in server/keystore.
export const JEV_FLAGS = {
  highlights: 'JEV_HIGHLIGHTS',
  cleanup: 'JEV_CLEANUP',
  routing: 'JEV_ROUTING',
  catalog: 'DECISION_SEARCH',
  spoken: 'DECISION_SEARCH',
  translation: 'DECISION_TRANSLATION',
  publish: 'DECISION_PUBLISH',
} as const;

export type JevTask = keyof typeof JEV_FLAGS;
export const JEV_MAX_CLIPS = 240;
export const JEV_MAX_TOOLS = 160;
export const MAX_SEARCH_CANDIDATES = 24;

export interface JevRequest {
  task: JevTask;
  candidates: string[];
  request?: string;
  topic?: string;
}

export interface JevScore {
  match: number;
  complete?: number;
  engaging?: number;
}

export function validScores(value: unknown, input: JevRequest): value is JevScore[] {
  const valid = (p: unknown) => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 1;
  return Array.isArray(value) && value.length === input.candidates.length && value.every((s) =>
    valid(s?.match) && (input.task !== 'highlights' || (valid(s?.complete) && valid(s?.engaging))));
}
