import { resolve } from 'node:path';
import { startEmbeddedServer } from '../desktop/embedded-server.ts';

const distDir = resolve(process.cwd(), 'dist');
const embedded = await startEmbeddedServer(distDir);
console.log(`[OpenChatCut] production API + static server listening on ${embedded.origin}`);

const shutdown = () => embedded.server.close(() => process.exit(0));
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
