import assert from 'node:assert/strict';
import { previewFontReadiness } from './previewFontReadiness';
assert.equal(await previewFontReadiness(Promise.resolve()), null);
assert.equal(await previewFontReadiness(Promise.reject(new Error('Failed to fetch'))), 'Failed to fetch');
assert.equal(await previewFontReadiness(new Promise(() => undefined), 5), 'Font loading timed out');
// A font request may settle after preview has already fallen back.
let rejectLate!: (error: Error) => void;
const late = new Promise((_, reject) => { rejectLate = reject; });
assert.equal(await previewFontReadiness(late, 5), 'Font loading timed out');
rejectLate(new Error('late font failure'));
await new Promise((resolve) => setTimeout(resolve, 0));
console.log('preview font readiness: successful, offline, stalled and late-failure paths passed');
