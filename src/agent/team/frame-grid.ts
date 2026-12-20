import type { Evidence, Sample } from './evidence';

// Slots are one-based, in the same order as the source timestamps. Reuse only
// byte-identical frames at the same PTS, never approximate adjacent cuts.
export function frameSlots(samples: Sample[]) {
  const unique: Sample[] = [];
  const slots = samples.map(sample => {
    const index = unique.findIndex(s => s.at === sample.at && s.data === sample.data);
    return index < 0 ? unique.push(sample) : index + 1;
  });
  return { unique, slots };
}

async function pack({ samples, signal }: { samples: Sample[]; signal: AbortSignal }) {
  const { unique, slots } = frameSlots(samples);
  const cols = Math.ceil(Math.sqrt(unique.length));
  const rows = Math.ceil(unique.length / cols);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const images: ImageBitmap[] = [];
  try {
    for (const sample of unique) {
      signal.throwIfAborted();
      const raw = atob(sample.data);
      const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
      images.push(await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' })));
    }
    signal.throwIfAborted();
    const w = Math.max(...images.map(x => x.width));
    const h = Math.max(...images.map(x => x.height));
    const scale = Math.min(1, 512 / Math.max(w, h));
    const width = Math.round(w * scale);
    const height = Math.round(h * scale);
    if (!width || !height) return;
    canvas.width = cols * width;
    canvas.height = rows * (height + 20);
    ctx.fillStyle = '#151515';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = '15px sans-serif';
    ctx.imageSmoothingQuality = 'high';
    images.forEach((image, index) => {
      const x = (index % cols) * width;
      const y = Math.floor(index / cols) * (height + 20);
      ctx.fillText(String(index + 1), x + 5, y + 15);
      const dx = Math.round(image.width * scale);
      const dy = Math.round(image.height * scale);
      ctx.drawImage(image, x + Math.floor((width - dx) / 2), y + 20 + Math.floor((height - dy) / 2), dx, dy);
    });
    let jpeg = canvas.toDataURL('image/jpeg', 0.88).split(',')[1];
    if (jpeg?.length >= 300000) jpeg = canvas.toDataURL('image/jpeg', 0.78).split(',')[1];
    if (jpeg && jpeg.length < 300000) return { slots, jpeg };
  } finally {
    images.forEach(image => image.close());
    canvas.width = canvas.height = 0;
  }
}

export async function compactFrames({
  evidence,
  signal,
}: {
  evidence: Evidence;
  signal: AbortSignal;
}): Promise<Evidence> {
  if (evidence.samples.length < 4 || typeof document === 'undefined' || typeof createImageBitmap === 'undefined')
    return evidence;
  try {
    const grid = await pack({ samples: evidence.samples, signal });
    if (grid) return { ...evidence, grid };
  } catch {
    signal.throwIfAborted();
  }
  return evidence;
}
