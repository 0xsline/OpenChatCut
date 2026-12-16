// Snapshot from https://openrouter.ai/api/v1/models?output_modalities=decisions (2026-12-16).
// Only /api/v1/decisions endpoints. Extraction-only models cannot answer Noul or Choice.
const routerModels: [string, string][] = [
  ["antdigital/lingdt-decision-fast-1.0:free","Ant Digital: LingDT Decision Fast 1.0 (free)"],
  ["baseten/bison-1","Baseten: Bison 1"],
  ["baseten/elephant-1","Baseten: Elephant 1"],
  ["baseten/groundhog-1","Baseten: Groundhog 1"],
  ["baseten/joey-1","Baseten: Joey 1"],
  ["baseten/mammoth-1","Baseten: Mammoth 1"],
  ["cloudflare/clef","Cloudflare: Clef"],
  ["cloudflare/clef-2","Cloudflare: Clef 2"],
  ["cloudflare/clef-flash","Cloudflare: Clef Flash"],
  ["cloudflare/clef-omni","Cloudflare: Clef Omni"],
  ["google/gemini-decision-1","Google: Gemini Decision 1"],
  ["google/gemini-decision-2","Google: Gemini Decision 2"],
  ["~google/gemini-decision-latest","Google: Gemini Decision Latest"],
  ["heygen/heygen-decision-1","HeyGen: HeyGen Decision 1"],
  ["heygen/heygen-decision-1-turbo","HeyGen: HeyGen Decision 1 Turbo"],
  ["jaredpalmer/kev-4b","Jared Palmer: Kev 4B"],
  ["~liquid/d1-latest","LiquidAI: d1 Latest"],
  ["liquid/d1-ultra","LiquidAI: d1-ultra"],
  ["~liquid/d1-ultra-latest","LiquidAI: d1-ultra Latest"],
  ["liquid/d1.2","LiquidAI: d1.2"],
  ["liquid/d1.3","LiquidAI: d1.3"],
  ["liquid/d1.3-ultra","LiquidAI: d1.3-ultra"],
  ["microsoft/microsoft-decision-1","Microsoft: Microsoft-Decision-1"],
  ["microsoft/microsoft-decision-1.1","Microsoft: Microsoft-Decision-1.1"],
  ["morph/prism","Morph: Prism"],
  ["morph/reflex","Morph: Reflex"],
  ["nace-ai/drex-max","Nace.AI: Drex Max"],
  ["nace-ai/drex-max-finance","Nace.AI: Drex Max Finance"],
  ["nace-ai/drex-max-v2","Nace.AI: Drex Max v2"],
  ["nvidia/nemotron-3.5-decision-8b","NVIDIA: Nemotron 3.5 Decision 8B"],
  ["nvidia/nemotron-3.5-decision-8b:free","NVIDIA: Nemotron 3.5 Decision 8B (free)"],
  ["openai/gpt-6-luna-decisions","OpenAI: GPT-6 Luna Decisions"],
  ["parallel/decisions-fast","Parallel: Decisions Fast"],
  ["~perplexity/pplx-decider-flash-latest","Perplexity: Decider Flash Latest"],
  ["~perplexity/pplx-decider-flash-latest:free","Perplexity: Decider Flash Latest (free)"],
  ["perplexity/pplx-decider-flash-v1.2","Perplexity: Decider Flash V1.2"],
  ["perplexity/pplx-decider-flash-v1.3:free","Perplexity: Decider Flash V1.3 (free)"],
  ["~perplexity/pplx-decider-latest","Perplexity: Decider Latest"],
  ["~perplexity/pplx-decider-latest:free","Perplexity: Decider Latest (free)"],
  ["perplexity/pplx-decider-v1.2","Perplexity: Decider V1.2"],
  ["perplexity/pplx-decider-v1.3:free","Perplexity: Decider V1.3 (free)"],
  ["respan/span-01","Respan: Span-01"],
  ["respan/span-01-lite","Respan: Span-01 Lite"],
  ["respan/span-01-lite:free","Respan: Span-01 Lite (free)"],
  ["respan/span-02","Respan: Span-02"],
  ["scaledown/classify-1","ScaleDown: Classify-1"],
  ["togethercomputer/tev1-4b-experimental","Together: Tev1 4B Experimental"],
  ["typesafe/jev-1.13","TypeSafe: Jev 1.13"],
  ["typesafe/jev-1.14","TypeSafe: Jev 1.14"],
  ["~typesafe/jev-latest","TypeSafe: Jev Latest"],
  ["upstage/solar-decide","Upstage: Solar Decide"],
  ["upstage/solar-decide-flash","Upstage: Solar Decide Flash"],
];

function direct(ids: string[]) {
  return ids.map(id => ({ id, name: id }));
}

export const decisionCatalog = {
  typesafe: direct(['jev-1.14.0', 'jev-latest', 'jev-preview', 'jev-1.13.0']),
  liquid: direct(['d1.3-ultra', 'd1.3', 'd1.2-ultra', 'd1.2']),
  cloudflare: direct(['clef-2', 'clef-flash', 'clef-omni', 'clef']),
  openrouter: routerModels.map(([id, name]) => ({ id, name })),
};

export type DecisionService = keyof typeof decisionCatalog;
const marks: Record<string, string> = {
  'antdigital': 'antdigital.ico',
  'baseten': 'baseten.png',
  'cloudflare': 'cloudflare.png',
  'google': 'google.png',
  'heygen': 'heygen.ico',
  'jaredpalmer': 'jaredpalmer.ico',
  'liquid': 'liquid.ico',
  'microsoft': 'microsoft.ico',
  'morph': 'morph.ico',
  'nace-ai': 'nace-ai.png',
  'nvidia': 'nvidia.ico',
  'openai': 'openai.ico',
  'openrouter': 'openrouter.png',
  'parallel': 'parallel.ico',
  'perplexity': 'perplexity.ico',
  'respan': 'respan.png',
  'scaledown': 'scaledown.png',
  'togethercomputer': 'togethercomputer.png',
  'typesafe': 'typesafe.png',
  'upstage': 'upstage.png',
};

export function decisionMark(service: DecisionService, model?: string) {
  const maker = service === 'openrouter' && model ? model.replace(/^~/, '').split('/')[0] : service;
  return '/decision-icons/' + (Object.hasOwn(marks, maker) ? marks[maker] : marks[service]);
}
