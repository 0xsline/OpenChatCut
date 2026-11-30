import assert from 'node:assert/strict';
import { kindOf, kindOfDescriptor } from './mediaProbe';
import { classifyExternalFile } from './externalFileDrop';

// These formats all enter the server's normalize-media video path. Camera
// files commonly arrive with an empty or generic MIME type on Windows.
for (const extension of ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'mpeg', 'mpg', 'mts', 'm2ts', 'ts', '3gp', '3g2', 'wmv']) {
  for (const type of ['', 'application/octet-stream']) {
    const file = new File(['fixture'], `camera.${extension.toUpperCase()}`, { type });
    assert.equal(kindOfDescriptor(file.name, file.type), 'video', `${extension} must be recognized without a video MIME`);
    assert.equal(kindOf(file), 'video', `${extension} must enter normal file compatibility processing`);
    assert.deepEqual(classifyExternalFile(file), { type: 'media', mediaKind: 'video' },
      `${extension} must also be a media drop on the timeline`);
  }
}
assert.equal(kindOfDescriptor('unsupported.flv', 'video/x-flv'), null,
  'ffprobe support alone must not enable extensions skipped by normalization');
assert.equal(kindOfDescriptor('payload.exe', 'video/mp4'), null,
  'a video MIME must not override an unsupported explicit extension');

assert.equal(kindOfDescriptor('clip.MOV', ''), 'video');
assert.equal(kindOfDescriptor('voice', 'audio/mpeg'), 'audio');
assert.equal(kindOfDescriptor('sticker.gif', 'application/octet-stream'), 'gif');
assert.equal(kindOfDescriptor('IMG_0001.HEIC', 'application/octet-stream'), 'image');
assert.equal(kindOfDescriptor('payload.exe', 'application/octet-stream'), null);
assert.equal(kindOfDescriptor('design.psd', 'image/vnd.adobe.photoshop'), null);

console.log('mobileUploadApi.verify: ok');
