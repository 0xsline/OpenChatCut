/**
 * Local server route behind the `track_objects` agent tool:
 *   POST /api/track-objects  { src, mode?, prompt?, points?, boxes?, timeStart?, timeEnd?, sampleFps?, maxObjects?, detectionThreshold? }
 *
 * The route only reads persisted local /media/uploads files; fal credentials
 * come from the existing FAL_KEY keystore entry. See server/object-tracking/*.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import {
  ObjectTrackingError,
  executeObjectTracking,
  type ObjectTrackingDeps,
} from '../object-tracking/service.ts';

const MAX_BODY_BYTES = 128 * 1024;

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

export type TrackObjectsHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/** Factory kept separate from the Vite plugin so routes can be verified with injected dependencies. */
export function createTrackObjectsHandler(deps: ObjectTrackingDeps = {}): TrackObjectsHandler {
  return async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method not allowed — use POST' });
      return;
    }
    let body: unknown;
    try {
      body = await readJson(req);
    } catch (error) {
      sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) });
      return;
    }
    try {
      const result = await executeObjectTracking(body, deps);
      sendJson(res, 200, result);
    } catch (error) {
      if (error instanceof ObjectTrackingError) {
        sendJson(res, error.status, { error: error.message, code: error.code });
        return;
      }
      sendJson(res, 500, {
        error: `object tracking failed: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  };
}

export function objectTrackingPlugin(): Plugin {
  const handler = createTrackObjectsHandler();
  return {
    name: 'openchatcut-object-tracking',
    configureServer(server) {
      server.middlewares.use('/api/track-objects', (req, res) => {
        void handler(req, res);
      });
    },
  };
}
