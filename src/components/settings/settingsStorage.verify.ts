import assert from 'node:assert/strict';
import { SETTINGS_CATEGORIES } from './settingsSchema.ts';

const storageCategory = SETTINGS_CATEGORIES.find((category) => category.key === 'cloud');
const storageGroup = storageCategory?.groups.find((group) => group.key === 'storage');
assert.ok(storageGroup, 'storage settings group must exist');
assert.equal(storageGroup.title, '默认工程位置');
assert.deepEqual(
  storageGroup.vendors.filter((vendor) => vendor.vendor === 'localdisk')
    .flatMap((vendor) => vendor.fields.map((field) => field.name)),
  ['OPENCHATCUT_DATA_DIR', 'MEDIA_DIR'],
  'project database and generated/uploaded media locations must be independently visible',
);
assert.equal(
  storageCategory?.groups.some((group) => group.key === 'local-files'),
  false,
  'Agent path allowlists are advanced configuration, not a second storage-location setting',
);

process.stdout.write('settingsStorage.verify: project and media locations passed\n');
