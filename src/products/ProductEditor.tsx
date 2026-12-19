import { Icon } from '../components/icons';
import { useRef } from 'react';
import { limits, newPoint, pointLines, updatePoint, type Product } from './catalog';
import { addPictures } from './photos';
import { useProductCopy } from './copy';

type Props = {
  bulk: string;
  setBulk: (text: string) => void;
  value: Product;
  change: (product: Product) => void;
  fail: (error: unknown) => void;
  busy: (value: boolean) => void;
};

export function ProductEditor({ bulk, setBulk, value, change, busy, fail }: Props) {
  const l = useProductCopy();
  const input = useRef<HTMLInputElement>(null);
  const patch = (delta: Partial<Product>) => change({ ...value, ...delta });
  const field = (key: keyof typeof limits) =>
    <label key={key} className={['details', 'avoid'].includes(key) ? 'pl-wide' : ''}>
      {l[key]}{key === 'name' && ' *'}
      <input type={key === 'until' ? 'date' : 'text'} required={key === 'name'}
        value={value[key]} maxLength={limits[key]}
        onChange={e => patch({ [key]: e.target.value })} />
    </label>;
  const append = (lines: string[]) => {
    if (value.points.length + lines.length > 30) return fail(Error('point'));
    patch({ points: value.points.concat(lines.map(newPoint)) });
    setBulk('');
  };
  const move = ({ from, to }: { from: number; to: number }) => {
    const points = [...value.points];
    points.splice(to, 0, ...points.splice(from, 1));
    patch({ points });
  };
  async function add(files: File[]) {
    busy(true);
    try { patch({ photos: await addPictures({ existing: value.photos, files }) }); }
    catch (error) { fail(error); } finally { busy(false); }
  }
  return <>
    <h3>{l.base}</h3>
    <div className="pl-grid">{(Object.keys(limits) as (keyof typeof limits)[]).map(field)}</div>
    <div className="pl-row"><h3>{l.photos} · {value.photos.length}</h3>
      <button type="button" onClick={() => input.current?.click()} disabled={value.photos.length >= 6}>{l.addPhotos}</button>
      <input hidden type="file" accept="image/jpeg,image/png,image/webp" multiple ref={input}
        onChange={e => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void add(files); }} />
    </div>
    <small>{l.photoHint}</small>
    <div className="pl-photos">{value.photos.map((photo, index) => <figure key={index}>
      <img src={photo.data} alt={photo.name} />
      <button type="button" aria-label={l.removePhoto} onClick={() => patch({ photos: value.photos.filter((_, i) => i !== index) })}><Icon name="x" size={14} /></button>
    </figure>)}</div>
    <h3>{l.facts} · {value.points.length}/30</h3>
    <small>{l.proofHint}</small>
    {value.points.map((row, i) => {
      const update = (delta: Parameters<typeof updatePoint>[0]['patch']) =>
        patch({ points: value.points.map(item => item === row ? updatePoint({ point: row, patch: delta }) : item) });
      return <div key={row.id} className="pl-point">
        <div className="pl-row">
          <strong>#{i + 1}</strong>
          <label className="pl-check"><input type="checkbox" checked={row.verified}
            onChange={e => update({ verified: e.target.checked })} />{l.verified}</label>
          <span className="pl-space" />
          <button type="button" aria-label={l.up} disabled={!i} onClick={() => move({ from: i, to: i - 1 })}><Icon name="arrowUp" size={14} /></button>
          <button type="button" aria-label={l.down} disabled={i === value.points.length - 1} onClick={() => move({ from: i, to: i + 1 })}><span style={{ display: 'flex', transform: 'rotate(180deg)' }}><Icon name="arrowUp" size={14} /></span></button>
          <button type="button" aria-label={l.removeFact} onClick={() => patch({ points: value.points.filter(p => p !== row) })}><Icon name="x" size={14} /></button>
        </div>
        <div className="pl-grid">
          {(['text', 'benefit', 'proof'] as const).map(key => <label key={key} className={key === 'proof' ? 'pl-wide' : ''}>
            {key === 'text' ? l.claim : l[key]}
            <input value={row[key]} maxLength={key === 'proof' ? 200 : 150} onChange={e => update({ [key]: e.target.value })} />
          </label>)}
        </div>
      </div>;
    })}
    <button type="button" disabled={value.points.length >= 30} onClick={() => append([''])}><Icon name="plus" size={13} />{l.add}</button>
    <div className="pl-bulk">
      <textarea aria-label={l.paste} placeholder={l.paste} rows={2} value={bulk} maxLength={4530}
        onChange={e => setBulk(e.target.value)} />
      <button type="button" disabled={!bulk.trim()} onClick={() => append(pointLines(bulk))}>{l.split}</button>
    </div>
  </>;
}
