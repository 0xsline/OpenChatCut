import { JEV_FLAGS, validScores, type JevRequest, type JevScore, type JevTask } from '../../shared/jev';
import { activeDecisionId, decisionEnabled } from '../agent/capabilities';

export const jevEnabled = (task: JevTask) => decisionEnabled(JEV_FLAGS[task]);

export async function requestScores(input: JevRequest, signal?: AbortSignal): Promise<JevScore[]> {
  signal?.throwIfAborted();
  if (!jevEnabled(input.task)) throw new Error('disabled');
  const selected = activeDecisionId();
  let response: Response;
  let body: { scores?: unknown; error?: string };
  try {
    response = await fetch('/api/decision/jev', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input), signal,
    });
    body = await response.json();
  } catch {
    signal?.throwIfAborted();
    throw new Error('unavailable');
  }
  signal?.throwIfAborted();
  if (!response.ok) {
    const code = body?.error;
    const known = ['disabled', 'authentication', 'too_large', 'invalid_candidates', 'rate_limit', 'timeout', 'invalid_response'];
    throw new Error(code && known.includes(code) ? code : 'unavailable');
  }
  if (!validScores(body?.scores, input)) throw new Error('invalid_response');
  if (!jevEnabled(input.task) || selected !== activeDecisionId()) throw new Error('disabled');
  return body.scores;
}
