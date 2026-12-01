import { DirectoryScanLimitError } from '../../shared/directory-scan';
import assert from 'node:assert/strict';
import {
  collectDroppedFiles,
  DIRECTORY_SCAN_MAX_DEPTH,
  DIRECTORY_SCAN_MAX_FILES,
  DIRECTORY_SCAN_MAX_ENTRIES,
  pickMediaFolder,
  hasDirectoryEntries,
} from './directoryDrop';
import { materializeDirectoryFolders } from './useMediaPoolFileImport';

function fileEntry(file: File): FileSystemFileEntry {
  return {
    isFile: true,
    isDirectory: false,
    name: file.name,
    fullPath: `/${file.name}`,
    filesystem: {} as FileSystem,
    getParent: () => undefined,
    file: (resolve: (value: File) => void) => resolve(file),
  } as unknown as FileSystemFileEntry;
}

function directoryEntry(name: string, children: FileSystemEntry[]): FileSystemDirectoryEntry {
  return {
    isFile: false,
    isDirectory: true,
    name,
    fullPath: `/${name}`,
    filesystem: {} as FileSystem,
    getParent: () => undefined,
    createReader: () => {
      let read = false;
      return {
        readEntries: (resolve: (entries: FileSystemEntry[]) => void) => {
          const entries = read ? [] : children;
          read = true;
          resolve(entries);
        },
      } as FileSystemDirectoryReader;
    },
  } as unknown as FileSystemDirectoryEntry;
}

function item(entry: FileSystemEntry | null, file: File | null = null): DataTransferItem {
  return {
    kind: 'file',
    type: file?.type ?? '',
    getAsFile: () => file,
    getAsString: () => undefined,
    webkitGetAsEntry: () => entry,
  } as unknown as DataTransferItem;
}

function transfer(items: DataTransferItem[], files: File[] = []): DataTransfer {
  return {
    items: items as unknown as DataTransferItemList,
    files: files as unknown as FileList,
  } as DataTransfer;
}

{
  const avi = new File(['avi'], 'camera.avi', { type: 'video/x-msvideo' });
  const mpeg = new File(['mpeg'], 'camera.mpeg', { type: 'video/mpeg' });
  const flat = transfer([item(fileEntry(avi), avi), item(fileEntry(mpeg), mpeg)], [avi, mpeg]);
  assert.equal(hasDirectoryEntries(flat), false);
  const result = await collectDroppedFiles(flat);
  assert.equal(result.scanned, false, 'flat drops must not enter recursive classification');
  assert.deepEqual(result.files, [avi, mpeg], 'flat DataTransfer.files must pass through unchanged');
  assert.deepEqual(result.folderPaths, [[], []], 'flat files stay in the current media folder');
}

{
  const supported = new File(['video'], 'nested.mp4', { type: 'video/mp4' });
  const document = new File(['text'], 'notes.txt', { type: 'text/plain' });
  const other = new File(['psd'], 'poster.psd', { type: 'application/octet-stream' });
  const nested = directoryEntry('folder', [
    directoryEntry('cuts', [fileEntry(supported)]),
    fileEntry(document),
    fileEntry(other),
  ]);
  const dropped = transfer([item(nested)]);
  assert.equal(hasDirectoryEntries(dropped), true, 'an actual directory entry enables recursion');
  const result = await collectDroppedFiles(dropped);
  assert.equal(result.scanned, true);
  assert.deepEqual(result.files, [supported, document, other]);
  assert.deepEqual(result.folderPaths, [['folder', 'cuts'], ['folder'], ['folder']], 'every file must retain its directory hierarchy');
  assert.deepEqual(result.directories, [['folder'], ['folder', 'cuts']], 'nested folders must be retained');
  assert.equal(result.unsupportedFiles, 0, 'project folders accept document and opaque files');
}

{
  let entry: FileSystemEntry = fileEntry(new File(['x'], 'deep.mp4', { type: 'video/mp4' }));
  for (let depth = 0; depth <= DIRECTORY_SCAN_MAX_DEPTH + 1; depth += 1) {
    entry = directoryEntry(`level-${depth}`, [entry]);
  }
  await assert.rejects(collectDroppedFiles(transfer([item(entry)])),
    (error) => error instanceof DirectoryScanLimitError && error.kind === 'depth');
}

{
  const files = Array.from({ length: DIRECTORY_SCAN_MAX_FILES + 1 }, (_, index) => (
    fileEntry(new File([String(index)], `clip-${index}.mp4`, { type: 'video/mp4' }))
  ));
  assert.equal((await collectDroppedFiles(transfer([item(directoryEntry('boundary', files.slice(0, DIRECTORY_SCAN_MAX_FILES)))]))).files.length, DIRECTORY_SCAN_MAX_FILES);
  await assert.rejects(collectDroppedFiles(transfer([item(directoryEntry('large', files))])),
    (error) => error instanceof DirectoryScanLimitError && error.kind === 'files');
}

{
  const created: string[] = [];
  const folderIds = materializeDirectoryFolders({
    files: [{ name: 'a.mp4' } as File, { name: 'b.mp4' } as File],
    folderPaths: [['travel', 'day-1'], ['travel', 'day-2']],
    directories: [['travel'], ['travel', 'day-1'], ['travel', 'day-2']],
    scanned: true,
    unsupportedFiles: 0,
    limitReached: false,
    depthReached: false,
  }, 'current', (name, parentId) => {
    const id = `${parentId}/${name}`;
    created.push(id);
    return id;
  });
  assert.deepEqual(created, ['current/travel', 'current/travel/day-1', 'current/travel/day-2']);
  assert.deepEqual(folderIds, ['current/travel/day-1', 'current/travel/day-2']);
}

// User's large mixed folder: documents do not consume the media quota.
const mixed = Array.from({ length: 4171 }, (_, index) => fileEntry(new File(['x'],
  index < 1150 ? `notes-${index}.txt` : `clip-${index}.mp4`)));
const flatMixedFiles = mixed.map((entry) => new File(['x'], entry.name));
const flatMixed = await collectDroppedFiles(transfer(
  flatMixedFiles.map((file) => item(fileEntry(file), file)), flatMixedFiles,
));
assert.equal(flatMixed.scanned, false);
assert.deepEqual(flatMixed.files, flatMixedFiles, 'flat 4171-file drop must not truncate or count nonmedia against media quota');
const progress: number[] = [];
const large = await collectDroppedFiles(transfer([item(directoryEntry('mixed', mixed))]), {
  onProgress: (value) => progress.push(value.scannedEntries),
});
assert.equal(large.files.length, 4171);
assert.equal(large.files.filter((file) => file.name.endsWith('.mp4')).length, 3021);
assert.equal(progress.at(-1), 4171);
assert.ok(progress.length > 1);

const abort = new AbortController();
await assert.rejects(collectDroppedFiles(transfer([item(directoryEntry('cancel', mixed))]), {
  signal: abort.signal, onProgress: () => abort.abort(),
}), { name: 'AbortError' });
await assert.rejects(collectDroppedFiles(transfer([]), { signal: abort.signal }), { name: 'AbortError' });

// Every entry, including nonmedia and empty directories, is bounded.
const wide = Array.from({ length: DIRECTORY_SCAN_MAX_ENTRIES + 1 }, (_, i) => directoryEntry(`empty-${i}`, []));
await assert.rejects(collectDroppedFiles(transfer([item(directoryEntry('wide', wide))])),
  (error) => error instanceof DirectoryScanLimitError && error.kind === 'entries');

// Exercise the picker/handle path, not just the legacy drop adapter.
const originalWindow = globalThis.window;
const handles = {
  name: 'picked', kind: 'directory',
  async *entries() {
    for (const entry of mixed) {
      yield [entry.name, { kind: 'file', name: entry.name, getFile: () => new Promise((resolve, reject) => entry.file(resolve, reject)) }];
    }
  },
} as unknown as FileSystemDirectoryHandle;
try {
  Object.assign(globalThis, { window: { showDirectoryPicker: async () => handles } });
  assert.equal((await pickMediaFolder()).files.length, 4171);
  const cancel = new AbortController();
  await assert.rejects(pickMediaFolder({ signal: cancel.signal, onProgress: () => cancel.abort() }), { name: 'AbortError' });
} finally {
  if (originalWindow === undefined) Reflect.deleteProperty(globalThis, 'window');
  else globalThis.window = originalWindow;
}
console.log('directoryDrop.verify: mixed 4171/3021, drop/picker, limits, progress, cancellation passed');
