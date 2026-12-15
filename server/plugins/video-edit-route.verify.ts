import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { seedKeystore } from '../keystore.ts';
import { videoGenerationPlugin } from './video.ts';

seedKeystore({ FAL_KEY: '' });

let middleware: ((req: IncomingMessage, res: ServerResponse) => Promise<void>) | undefined;
const plugin = videoGenerationPlugin({} as Parameters<typeof videoGenerationPlugin>[0]);
const configure = plugin.configureServer as (server: unknown) => void;
configure({
  middlewares: { use: (_path: string, handler: typeof middleware) => { middleware = handler; } },
  config: { logger: { error() {} } },
});

const body = {
  model: 'fal',
  mode: 'edit',
  falModel: 'kling-o3-edit-standard',
  prompt: 'Make the coat red',
  sourceAssetId: 'asset-1',
  sourceStartSeconds: 0,
  sourceDurationSeconds: 4,
  refVideoPaths: ['/media/uploads/source.mp4'],
};
const req = Object.assign(Readable.from([JSON.stringify(body)]), { method: 'POST' }) as IncomingMessage;
let responseBody = '';
const res = {
  statusCode: 0,
  headersSent: false,
  setHeader() {},
  end(value: string) { responseBody = value; },
} as unknown as ServerResponse;

await middleware!(req, res);
const parsed = JSON.parse(responseBody) as { error?: string };
assert.equal(res.statusCode, 400);
assert.match(parsed.error ?? '', /Fal is not configured\. Set FAL_KEY/);
console.log('video edit route missing-key check passed');
