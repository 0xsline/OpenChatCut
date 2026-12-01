import assert from 'node:assert/strict';
import { normalizeUploadedVideo, normalizationMessage, type MediaNormalizationStatus } from './upload';
import type { NormalizationInfo } from '../../server/media-normalization-info';
import { ensureLocaleDict, getLocale, setLocale, t } from '../i18n/locale';
import { mediaCompatibilityErrorMessage, mediaImportErrorMessage } from './mediaImportConflict';

const plan: NormalizationInfo = {
  required: true, reason: 'audio codec pcm_s24le is not browser-aligned', mode: 'audio-transcode',
  sourceBytes: 2 * 1024 ** 3, estimatedAdditionalBytes: 2.1 * 1024 ** 3, reused: false,
};
const src = '/media/uploads/reference.mov';
const path = '/media/uploads/reference.normalized.mp4';
const originalFetch = globalThis.fetch;
const statuses: MediaNormalizationStatus[] = [];
let calls = 0;
try {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/normalize-media');
    const body = JSON.parse(String(options?.body));
    assert.equal(body.src, src);
    calls++;
    if (body.preview) {
      assert.equal(calls, 1);
      return Response.json({ ok: true, ...plan, path });
    }
    assert.equal(statuses[0]?.phase, 'planned', 'the plan must be emitted before requesting derivative creation');
    assert.equal(statuses[0]?.mode, 'audio-transcode');
    return Response.json({ ok: true, ...plan, path, width: 3840, height: 2160, fps: 30000 / 1001 });
  };
  const result = await normalizeUploadedVideo(src, (status) => statuses.push(status));
  assert.equal(result.src, path);
  assert.deepEqual([result.width, result.height], [3840, 2160]);
  assert.equal(calls, 2);
  assert.deepEqual(statuses.map((status) => status.phase), ['planned', 'ready']);
  assert.ok(normalizationMessage(plan).includes(String(plan.sourceBytes)));
  assert.ok(normalizationMessage(plan).includes(String(plan.estimatedAdditionalBytes)));
  assert.ok(normalizationMessage(plan).includes('AAC'));

  calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls++;
    const preview = JSON.parse(String(options?.body)).preview;
    return preview ? Response.json({ ...plan, path }) : Response.json({
      code: 'NORMALIZE_INSUFFICIENT_SPACE', error: 'Not enough destination space', normalization: plan,
    }, { status: 507 });
  };
  await assert.rejects(normalizeUploadedVideo(src), /Not enough destination space/,
    'low space after preview must propagate rather than silently returning the incompatible original');
  assert.equal(calls, 2);

  calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ error: 'Not enough destination space', normalization: plan }, { status: 507 });
  };
  await assert.rejects(normalizeUploadedVideo(src), /Not enough destination space/);
  assert.equal(calls, 1, 'a rejected preview must not start processing');

  globalThis.fetch = async () => { throw new Error('compatibility service unavailable'); };
  await assert.rejects(normalizeUploadedVideo(src), /compatibility service unavailable/);

  calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ code: 'MEDIA_PROBE_FAILED', error: 'video compatibility check failed: no video stream' }, { status: 422 });
  };
  await assert.rejects(normalizeUploadedVideo(src), /video compatibility check failed: no video stream/);
  assert.equal(calls, 1, 'probe failure cannot return an unchecked source or start execution');

  calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ ok: true, path: src, normalized: false, reason: 'skip non-video extension' });
  };
  await assert.rejects(normalizeUploadedVideo(src), /server returned no compatibility plan/);
  assert.equal(calls, 1, 'an incomplete preview contract must fail before execution');

  calls = 0;
  statuses.length = 0;
  const accepted = { ...plan, required: false, mode: 'source' as const, estimatedAdditionalBytes: 0, reason: 'source accepted' };
  globalThis.fetch = async () => { calls++; return Response.json({ ok: true, ...accepted, path: src }); };
  assert.equal((await normalizeUploadedVideo(src, (status) => statuses.push(status))).src, src);
  assert.equal(calls, 2, 'even an accepted source repeats the authoritative server check');
  assert.deepEqual(statuses.map((status) => status.phase), ['planned', 'ready']);
  assert.equal(statuses[1]?.required, false);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('normalization-client.verify: preflight status and compatibility failure propagation passed');

const previousLocale = getLocale();
try {
  for (const locale of ['en', 'it'] as const) {
    await ensureLocaleDict(locale);
    setLocale(locale);
    const lowSpace = 'Not enough destination space for media compatibility processing: need approximately 7654321 additional bytes '
      + '(including safety headroom), 1234 bytes available. Free space or choose another media directory and retry.';
    const lowSpaceText = mediaCompatibilityErrorMessage(new Error(lowSpace), t);
    assert.ok(lowSpaceText);
    assert.ok(lowSpaceText.includes('7654321') && lowSpaceText.includes('1234'));
    assert.equal(/[\u3400-\u9fff]/u.test(lowSpaceText), false, `${locale} must not fall back to a Chinese key`);
    assert.equal(mediaImportErrorMessage(new Error(lowSpace)), lowSpaceText,
      'the shared import formatter must preserve actionable space information');
    const privateProbe = 'video compatibility check failed: ffprobe failed /private/camera.mov';
    const probeText = mediaCompatibilityErrorMessage(new Error(privateProbe), t);
    assert.equal(probeText, t('无法检查视频兼容性。请检查源文件及媒体工具后重试。'));
    assert.equal(probeText?.includes('/private/'), false);
    assert.equal(mediaImportErrorMessage(new Error(privateProbe)), probeText);
    const watchText = mediaCompatibilityErrorMessage(new Error('unable to continue directory watch'), t);
    assert.ok(watchText);
    assert.equal(/[\u3400-\u9fff]/u.test(watchText), false);
    assert.equal(watchText.includes('unable to continue directory watch'), false);
    const watchStatus = t('监听文件夹导入失败：{error}', { error: lowSpaceText });
    assert.ok(watchStatus.includes(lowSpaceText));
    if (locale === 'it') {
      assert.match(lowSpaceText, /Spazio insufficiente/);
      assert.match(watchStatus, /Importazione dalla cartella monitorata/);
      assert.match(probeText!, /Controlla il file originale/);
    }
    const remuxStatus = normalizationMessage({ ...plan, mode: 'remux', reason: 'source container requires MP4 remux' });
    assert.ok(remuxStatus.includes(t('源容器需要重新封装为 MP4')));
    assert.equal(remuxStatus.includes('source container requires MP4 remux'), false);
    assert.equal(/[\u3400-\u9fff]/u.test(remuxStatus), false);
    assert.equal(mediaCompatibilityErrorMessage(new Error('selected folder was not found'), t), null,
      'unrelated public directory errors keep their existing handling');
  }
} finally {
  setLocale(previousLocale);
}
console.log('normalization-client.verify: EN/IT space, probe, watcher and remux messages passed');
