import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';
import { resolveUploadFile, uploadDir, uploadNameOfSource } from '../media-dir.ts';
import { projectStoreHttpAuthorized, projectStoreReadAuthorized } from '../project-store-http-auth.ts';
import { isLoopbackAddress } from '../loopback-address.ts';

import type { MediaLocation } from '../../shared/media-location.ts';

export function mediaLocation(source: string | null, directory = uploadDir(), resolveFile = resolveUploadFile): Omit<MediaLocation, 'canReveal'> {
  if (!source) return { kind: 'folder', directory, path: directory, exists: existsSync(directory) };
  const name = uploadNameOfSource(source);
  if (!name) return { kind: 'external', directory, path: null, exists: false };
  const file = resolveFile(name) ?? join(directory, name);
  return { kind: 'file', directory: dirname(file), path: file, exists: existsSync(file) };
}

export function revealMediaLocation(location: Pick<MediaLocation, 'kind' | 'path' | 'exists'>, platform = process.platform): Promise<void> {
  if (!location.path || !location.exists) return Promise.reject(new Error('文件尚未保存在本机，请先下载或导出。'));
  const command = platform === 'darwin' ? 'open' : platform === 'win32' ? 'explorer.exe' : 'xdg-open';
  const args = platform === 'darwin' ? (location.kind === 'file' ? ['-R', location.path] : [location.path])
    : platform === 'win32' ? (location.kind === 'file' ? [`/select,${location.path}`] : [location.path])
      : [location.kind === 'file' ? dirname(location.path) : location.path];
  return new Promise((resolve, reject) => execFile(command, args, (error) => error ? reject(error) : resolve()));
}

export function mediaLocationPlugin(options: { reveal?: typeof revealMediaLocation } = {}): Plugin {
  return { name: 'openchatcut-media-location', configureServer(server) {
    server.middlewares.use('/api/media-location', async (req, res) => {
      const send = (status: number, body: unknown) => {
        res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body));
      };
      const write = req.method === 'POST';
      if (req.method !== 'GET' && !write) return send(405, { error: 'method not allowed' });
      if (!(write ? projectStoreHttpAuthorized(req) : projectStoreReadAuthorized(req))) return send(403, { error: 'invalid editor request' });
      const canReveal = isLoopbackAddress(req.socket.remoteAddress);
      if (write && !canReveal) return send(403, { error: '请在运行 OpenChatCut 的电脑上打开文件夹。' });
      const location = mediaLocation(new URL(req.url ?? '/', 'http://localhost').searchParams.get('src'));
      if (!write) return send(200, { ...location, canReveal });
      if (!location.path || !location.exists) return send(400, { error: '文件尚未保存在本机，请先下载或导出。' });
      try { await (options.reveal ?? revealMediaLocation)(location); send(200, { ok: true }); }
      catch (error) { send(400, { error: error instanceof Error ? error.message : String(error) }); }
    });
  } };
}
