import { decisionCatalog, type DecisionService } from './decision-catalog.ts';

export const DECISIONS = {
  typesafe: { title: 'TypeSafe Jev', key: 'TYPESAFE_API_KEY', model: 'DECISION_TYPESAFE_MODEL' },
  liquid: { title: 'Liquid AI', key: 'LIQUID_DECISION_API_KEY', model: 'DECISION_LIQUID_MODEL' },
  cloudflare: { title: 'Cloudflare', key: 'CLOUDFLARE_DECISION_TOKEN', model: 'DECISION_CLOUDFLARE_MODEL' },
  openrouter: { title: 'OpenRouter', key: 'OPENROUTER_DECISION_API_KEY', model: 'DECISION_OPENROUTER_MODEL' },
} as const;

export const decisionServices = Object.keys(DECISIONS) as DecisionService[];

// An absent selection preserves legacy Jev installations. Each task still requires opt-in.
export function decisionService(value?: string): DecisionService | undefined {
  if (!value) return 'typesafe';
  return decisionServices.find(id => id === value);
}

export function defaultDecisionModel(service: DecisionService) {
  return service === 'openrouter' ? 'typesafe/jev-1.14' : decisionCatalog[service][0].id;
}

export function decisionModel(service: DecisionService, selected?: string) {
  const id = selected || defaultDecisionModel(service);
  return decisionCatalog[service].some(item => item.id === id) ? id : undefined;
}
