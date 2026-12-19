import assert from 'node:assert/strict';
import {
  mcpEndpointCandidates,
  normalizeMcpUrl,
  detectLaunchSpec,
} from './mcp-launch.ts';

assert.equal(
  normalizeMcpUrl('http://127.0.0.1:5199'),
  'http://127.0.0.1:5199/api/external-mcp/mcp',
  'an origin gets the MCP route appended',
);
assert.equal(
  normalizeMcpUrl('http://127.0.0.1:6200/api/external-mcp/mcp'),
  'http://127.0.0.1:6200/api/external-mcp/mcp',
  'an explicit MCP path is kept',
);
assert.throws(() => normalizeMcpUrl('ftp://127.0.0.1:5199'), /http or https/);
assert.throws(() => normalizeMcpUrl('not a url'), /invalid MCP URL/);

assert.deepEqual(
  mcpEndpointCandidates({ rememberedPort: 6001 }),
  [
    'http://127.0.0.1:6001/api/external-mcp/mcp',
    'http://127.0.0.1:5199/api/external-mcp/mcp',
  ],
  'the remembered fallback port is tried before the canonical port',
);
assert.deepEqual(
  mcpEndpointCandidates({ rememberedPort: 5199 }),
  ['http://127.0.0.1:5199/api/external-mcp/mcp'],
  'duplicate ports collapse to one candidate',
);
assert.deepEqual(
  mcpEndpointCandidates({ explicitUrl: 'http://127.0.0.1:7000' }),
  ['http://127.0.0.1:7000/api/external-mcp/mcp'],
  'an explicit URL replaces automatic discovery',
);

const repoPackage = JSON.stringify({
  scripts: {
    'desktop:dev:shared': 'npm run desktop:build:main && electron desktop-dist/main.mjs',
    'dev:shared': 'vite --config config/vite.config.ts',
  },
});

// Platform app detection with an injected filesystem.
{
  const macPath = '/Applications/OpenChatCut.app/Contents/MacOS/OpenChatCut';
  const mac = detectLaunchSpec({
    platform: 'darwin',
    homeDir: '/Users/test',
    env: {},
    exists: (path) => path === macPath,
  });
  assert.equal(mac?.command, macPath);
  assert.deepEqual(mac?.args, []);
  const winPath = 'C:\\Users\\test\\AppData\\Local\\Programs\\OpenChatCut\\OpenChatCut.exe';
  const win = detectLaunchSpec({
    platform: 'win32',
    homeDir: 'C:\\Users\\test',
    env: { LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local', ProgramFiles: 'C:\\Program Files' },
    exists: (path) => path === winPath,
  });
  assert.equal(win?.command, winPath);
  const linux = detectLaunchSpec({
    platform: 'linux',
    homeDir: '/home/test',
    env: { PATH: '/usr/local/bin:/usr/bin' },
    exists: (path) => path === '/usr/local/bin/openchatcut',
  });
  assert.equal(linux?.command, '/usr/local/bin/openchatcut');
}

// Development checkout detection: electron when built, otherwise the Vite dev
// server, otherwise npm scripts.
{
  const root = '/repo';
  const files = new Set([
    '/repo/package.json',
    '/repo/node_modules/electron/cli.js',
    '/repo/desktop-dist/main.mjs',
    '/repo/dist/index.html',
    '/repo/node_modules/vite/bin/vite.js',
    '/repo/config/vite.config.ts',
  ]);
  const electron = detectLaunchSpec({
    platform: 'darwin',
    homeDir: '/Users/test',
    env: {},
    repoRoot: root,
    nodePath: '/node',
    exists: (path) => files.has(path),
    readFile: () => repoPackage,
  });
  assert.equal(electron?.description, 'OpenChatCut development electron app');
  assert.deepEqual(electron?.args, ['/repo/node_modules/electron/cli.js', '/repo/desktop-dist/main.mjs']);
  assert.equal(electron?.cwd, root);
  assert.equal(electron?.command, '/node');

  const vite = detectLaunchSpec({
    platform: 'darwin',
    homeDir: '/Users/test',
    env: {},
    repoRoot: root,
    nodePath: '/node',
    exists: (path) => files.has(path) && !path.includes('electron/cli.js'),
    readFile: () => repoPackage,
  });
  assert.equal(vite?.description, 'OpenChatCut development server');
  assert.deepEqual(vite?.args, [
    '/repo/node_modules/vite/bin/vite.js',
    '--config',
    'config/vite.config.ts',
  ]);

  const nothing = detectLaunchSpec({
    platform: 'darwin',
    homeDir: '/Users/test',
    env: {},
    repoRoot: root,
    exists: (path) => path === '/repo/package.json' || path === '/repo/desktop/main.ts',
    readFile: () => JSON.stringify({ scripts: {} }),
  });
  assert.equal(nothing, null, 'no app, electron build, vite or scripts means no launch spec');
}

console.log('mcp-launch.verify: ok');
