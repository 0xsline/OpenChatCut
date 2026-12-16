import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { JevError, parseJevInput, scoreWithJev, type JevDeps } from '../decision/jev.ts';

const MAX_BODY = 384 * 1024;

export function createJevHandler(deps: JevDeps = {}) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const abort = new AbortController();
    const cancel = () => abort.abort();
    res.once('close', cancel);
    const send = (status: number, data: unknown) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    try {
      if (req.method !== 'POST') throw new JevError(405, 'method');
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new JevError(415, 'content_type');
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > MAX_BODY) {
          req.resume();
          throw new JevError(413, 'too_large');
        }
        chunks.push(chunk);
      }
      const input = parseJevInput(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      const scores = await scoreWithJev(input, abort.signal, deps);
      send(200, { scores });
    } catch (error) {
      if (error instanceof JevError) send(error.status, { error: error.message });
      else send(400, { error: 'invalid_request' });
    } finally {
      res.off('close', cancel);
    }
  };
}

export function jevPlugin(): Plugin {
  return {
    name: 'openchatcut-jev',
    configureServer(server) {
      const handle = createJevHandler();
      server.middlewares.use('/api/decision/jev', (req, res) => { void handle(req, res); });
    },
  };
}
