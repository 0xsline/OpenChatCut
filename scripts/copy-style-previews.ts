import { cp, mkdir, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { VIDEO_STYLES } from '../src/library/videoStyleCatalog.ts';

const output = join(process.cwd(), 'dist', 'embed', 'style-previews');
await mkdir(output, { recursive: true });
for (const style of VIDEO_STYLES) {
  await copyFile(
    join(process.cwd(), 'style-library', style.id, 'DEMO.svg'),
    join(output, style.id + '.svg'),
  );
}
console.log('Copied 99 style preview frames to dist/embed/style-previews.');

await cp(join(process.cwd(), 'public', 'fonts'), join(process.cwd(), 'dist', 'embed', 'fonts'), { recursive: true });
console.log('Copied offline fonts to dist/embed/fonts.');
