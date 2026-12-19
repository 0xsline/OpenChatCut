import assert from 'node:assert/strict';
import { applyPreset, draftProduct, prepareProduct, makeBrief, replaceBrief, cloneVariant, parseTransfer, transfer, visibleProducts, selectBundle, updatePoint, scenarioValues } from './catalog';
import { save, remove, list } from './store';

async function verifyCatalog() {
  const p = draftProduct();
  p.name = '青岚杯';
  p.sku = ' QL-450 ';
  p.audience = '通勤';
  p.price = '88 元';
  p.until = '2026-09-21';
  p.avoid = '禁止承诺永久保温';
  p.points = [
    { id: 'cap', text: '旋盖', benefit: '容易开启', proof: '结构图 A', verified: true },
    { id: 'size', text: '450 mL', benefit: '', proof: '规格表 B', verified: true },
    { id: 'draft', text: '保温 72 小时', benefit: '', proof: '', verified: false },
  ];
  p.bundles = [{ name: '通勤版', ids: ['size', 'draft'] }];
  const item = prepareProduct(p);
  assert.deepEqual(selectBundle({ product: item, ids: item.bundles[0].ids }), ['size']);
  const cfg = { product: item, ids: ['cap', 'draft'], today: '2026-09-22', withPrice: true, zh: true };
  const first = makeBrief(cfg);
  const story = applyPreset({ draft: '15 秒\n' + first, prompt: '宣传片' });
  assert.equal(story, '宣传片\n15 秒\n' + first);
  assert.equal(applyPreset({ draft: story, prompt: '宣传片' }), story);
  assert.equal(applyPreset({ draft: 'other', prompt: 'new' }), 'new');
  assert.match(first, /旋盖/);
  assert.match(first, /结构图 A/);
  assert.match(first, /容易开启/);
  assert.match(first, /禁止承诺/);
  assert.doesNotMatch(first, /72|450 mL|88 元/);
  assert.match(makeBrief({ ...cfg, today: item.until }), /88 元/);
  assert.doesNotMatch(makeBrief({ ...cfg, withPrice: false, today: item.until }), /88 元/);
  assert.equal(scenarioValues(cfg).price, '');
  assert.doesNotMatch(scenarioValues(cfg).sellingPoints, /72|450 mL/);
  assert.equal(updatePoint({ point: item.points[0], patch: { proof: 'revision' } }).verified, false);
  const other = cloneVariant(item);
  assert.notEqual(other.id, item.id);
  assert.equal(other.price, '');
  assert.equal(other.points.some(row => row.verified), false);
  other.name = '新款水壶';
  other.sku = 'K-2';
  const second = makeBrief({ ...cfg, product: other, ids: [] });
  const text = replaceBrief({ draft: '写脚本\n' + first + '\n保留结尾', brief: second });
  assert.match(text, /写脚本/);
  assert.match(text, /保留结尾/);
  assert.match(text, /新款水壶/);
  assert.doesNotMatch(text, /青岚杯|结构图 A/);
  assert.equal(replaceBrief({ draft: text, brief: second }), text);
  assert.deepEqual(visibleProducts({ items: [item, other], search: 'ql-450' }).map(i => i.id), [item.id]);
  const imported = parseTransfer(transfer(item));
  assert.notEqual(imported.id, item.id);
  assert.equal(imported.points.some(row => row.verified), false);
  assert.throws(() => replaceBrief({ draft: first + first, brief: second }), /ambiguous/);
  assert.throws(() => replaceBrief({ draft: '【Product brief】', brief: second }), /ambiguous/);
  assert.throws(() => prepareProduct({ ...item, details: first }));
  const pruned = prepareProduct({ ...item, points: [p.points[0]] });
  assert.equal(pruned.bundles.length, 0);
  const reordered = prepareProduct({ ...item, points: [...p.points].reverse() });
  assert.deepEqual(selectBundle({ product: reordered, ids: ['cap','size'] }), ['size','cap']);
  const withImage = prepareProduct({ ...item, photos: [{ name: 'files/cup.txt', data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' }] });
  assert.equal(parseTransfer(transfer(withImage)).photos[0].name, 'files_cup.png');
  assert.throws(() => prepareProduct({ ...item, photos: Array(7).fill(withImage.photos[0]) }));
  assert.throws(() => prepareProduct({ ...item, points: Array(31).fill(item.points[0]) }));
  assert.doesNotMatch(makeBrief({ ...cfg, zh: false, today: '2026-09-22' }), /72|88 元|450 mL/);
  assert.throws(() => parseTransfer('{"version":12}'));
  assert.throws(() => prepareProduct({ ...item, points: [item.points[0], item.points[0]] }));
  assert.throws(() => prepareProduct({ ...item, photos: [{name: 'remote', data: 'https://test.invalid'}] }));
  assert.throws(() => prepareProduct({ ...item, until: '2026-02-31' }));
  const saved = await save(item);
  const changed = await save({ ...saved, name: '青岚 2' });
  await assert.rejects(() => save({ ...saved, name: 'stale' }));
  await assert.rejects(() => remove(saved));
  await assert.rejects(() => save({ ...other, sku: 'ql-450' }));
  assert.equal((await list())[0].name, '青岚 2');
  await remove(changed);
  assert.equal((await list()).length, 0);
}
await verifyCatalog();
