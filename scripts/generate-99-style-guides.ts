import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { VIDEO_STYLES } from '../src/library/videoStyleCatalog.ts';
import { STYLE_DIRECTIVES } from '../src/library/styleDirectives.ts';
import { styledSceneSvg } from '../server/plugins/styled-video-render.ts';

const root = join(process.cwd(), 'style-library');
const illustrations: Record<string, string> = {
  'Illustration': 'flower', 'Print & Surface': 'document', 'Shapes & Typography': 'chart',
  'Film & Motion': 'camera', '3D Worlds': 'home', 'Data & Places': 'globe',
  'Screens & Interfaces': 'chart', 'Light & Signal': 'lightbulb', 'Documentary': 'document',
  'Characters & Panels': 'people', 'Handmade Materials': 'flower', 'Science & Instruments': 'compass',
  'Retro Play': 'chart', 'Product & Space': 'coin', 'Abstract Motion': 'lightbulb',
};
const categoryRules: Record<string, string> = {
  'Illustration': 'Build the image through drawn or painted marks; keep paper and pigment visible.',
  'Print & Surface': 'Use finite ink layers, transfer, registration or carved marks with tactile edges.',
  'Shapes & Typography': 'Treat type and geometry as the picture; preserve a clear reading order.',
  'Film & Motion': 'Use motivated framing, film response and held beats instead of constant camera drift.',
  '3D Worlds': 'Separate near, middle and far planes and give every object believable weight.',
  'Data & Places': 'Orient viewers with scale and landmarks before revealing routes or evidence.',
  'Screens & Interfaces': 'Show coherent screen states and move attention only when the state changes.',
  'Light & Signal': 'Draw one readable signal path with a bright core and controlled glow.',
  'Documentary': 'Show source, context and conclusion; keep every claim tied to supplied evidence.',
  'Characters & Panels': 'Keep character identity, pose logic and screen direction continuous.',
  'Handmade Materials': 'Make cuts, folds, joins and cast shadows visible as physical construction.',
  'Science & Instruments': 'Establish the specimen and scale, measure, then reveal the observed result.',
  'Retro Play': 'Use stepped timing, held poses and legible game states.',
  'Product & Space': 'Reveal material and product features with controlled light and purposeful framing.',
  'Abstract Motion': 'Use one repeatable visual system whose changes explain the concept.',
};
for (const style of VIDEO_STYLES) {
  const d = STYLE_DIRECTIVES.find((item) => item.id === style.id)!;
  const text = `# ${style.name}

- **ID:** \`${style.id}\`
- **Category:** ${style.category}
- **Identity:** ${style.look}

## Visual rules
- **Medium:** ${d.medium}.
- **Surface and marks:** ${d.surface}.
- **Composition:** ${d.composition}.
- **Motion:** ${d.motion}.
- **Category technique:** ${categoryRules[style.category]}

## Directing rules
Open on the subject and a clear question. Progress through concrete actions or evidence in an order the viewer can follow. Close with a useful resolution. Give every shot a visible action and one visual point of focus. Preserve the subject, palette, scale and screen direction between shots. Change shot size when the story changes; camera movement must direct attention.

## Sound
Keep narration clear and in the user's language. Use a quiet original music bed. Add short generated sound cues only when they correspond to visible actions; do not let effects cover speech.

## Avoid
- Generic title-card scenes with a stationary icon.
- Decorative details that compete with the subject.
- Unsupported factual claims or unreadable captions.
- Motion, sound or transitions without a story purpose.

## Self-check
${d.checks.map((check) => '- [ ] ' + check).join('\n')}
- [ ] Every scene shows a specific action in the selected medium.
- [ ] Subject continuity and the requested total duration are preserved.
- [ ] Final MP4 contains visible motion and audible narration.
`;
  const directory = join(root, style.id);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'STYLE.md'), text, 'utf8');
  const scene = {
    title: style.name,
    caption: style.look.slice(0, 125),
    visualDirection: style.look.slice(0, 180),
    narration: 'A small traveler follows a clear path and finds a welcoming place.',
    language: 'en',
    illustration: illustrations[style.category] ?? 'lightbulb',
    seconds: 4,
    styleId: style.id,
  };
  await writeFile(join(directory, 'DEMO.svg'), styledSceneSvg(scene), 'utf8');
  await writeFile(join(directory, 'DEMO.md'), `# ${style.name} demo frame

This original sample frame shows the shared story idea through the selected style's current code renderer.

![${style.name} sample frame](DEMO.svg)

Scene source:

\`\`\`json
${JSON.stringify(scene, null, 2)}
\`\`\`
`, 'utf8');
}
console.log('Generated 99 per-style STYLE.md guides and demo frames.');
