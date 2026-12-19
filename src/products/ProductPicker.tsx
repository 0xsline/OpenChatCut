import { Icon } from '../components/icons';
import { useState } from 'react';
import { canQuote, makeBrief, scenarioValues, selectBundle, type Product, type Selection } from './catalog';
import { useProductCopy } from './copy';

export type ProductMode = 'chat' | 'scenario' | 'library';
interface Props {
  cfg: Selection;
  mode: ProductMode;
  setIds: (ids: string[]) => void;
  setPrice: (include: boolean) => void;
  persist: (product: Product) => void;
  fail: (error: unknown) => void;
  importPhotos?: () => void;
}
export function ProductPicker({ cfg, mode, setIds, setPrice, persist, fail, importPhotos }: Props) {
  const l = useProductCopy();
  const { product: item, ids, withPrice } = cfg;
  const [name, setName] = useState('');
  function addBundle() {
    if (!name.trim() || !ids.length || item.bundles.some(g => g.name === name.trim()) || item.bundles.length >= 20) return fail(Error('group'));
    persist({ ...item, bundles: [...item.bundles, { name: name.trim(), ids }] });
    setName('');
  }
  const fields = scenarioValues(cfg);
  return <>
    <h2>{item.name}</h2>
    <small>{[item.brand, item.sku, item.audience].filter(Boolean).join(' · ')}</small>
    {item.details && <p>{item.details}</p>}
    {item.photos.length > 0 && <>
      <div className="pl-photos">{item.photos.map((photo, i) =>
        <a key={i} download={photo.name} href={photo.data} title={photo.name}><img alt={photo.name} src={photo.data} /></a>)}</div>
      {importPhotos && <button type="button" onClick={importPhotos}>{l.addMedia}</button>}
    </>}
    <div className="pl-row">
      <h3>{l.use} · {ids.length}/{item.points.length}</h3>
      <button type="button" className="pl-quiet" onClick={() => setIds(item.points.filter(row => row.verified).map(row => row.id))}>{l.all}</button>
      <button type="button" className="pl-quiet" onClick={() => setIds([])}>{l.none}</button>
    </div>
    {!item.points.length && <p>{l.noClaims}</p>}
    {item.points.map(row => <label key={row.id} className="pl-option">
      <input type="checkbox" disabled={!row.verified} checked={ids.includes(row.id)}
        onChange={e => setIds(e.target.checked ? [...ids, row.id] : ids.filter(id => id !== row.id))} />
      <span><strong>{row.text}</strong>{row.benefit && <p>{row.benefit}</p>}
        {row.proof && <small>{l.proof} · {row.proof}</small>}</span>
      <small className={row.verified ? '' : 'pl-alert'}>{row.verified ? l.verified : l.pending}</small>
    </label>)}
    {item.price && <label className="pl-check pl-offer">
      <input type="checkbox" checked={withPrice && canQuote(cfg)} disabled={!canQuote(cfg)}
        onChange={e => setPrice(e.target.checked)} />
      {l.quote} · {item.price} {item.until && ' / ' + item.until}
      {!canQuote(cfg) && <small className="pl-alert">{l.expiry}</small>}
    </label>}
    <h3>{l.bundles}</h3>
    <div className="pl-row">{item.bundles.map(g => <span className="pl-set" key={g.name}>
      <button type="button" onClick={() => setIds(selectBundle({ product: item, ids: g.ids }))}>{g.name}</button>
      <button type="button" aria-label={l.deleteBundle + ' ' + g.name}
        onClick={() => persist({ ...item, bundles: item.bundles.filter(group => group !== g) })}><Icon name="x" size={14} /></button>
    </span>)}</div>
    <div className="pl-row"><input placeholder={l.bundleName} aria-label={l.bundleName} value={name}
      maxLength={36} onChange={e => setName(e.target.value)} />
      <button type="button" disabled={!ids.length || !name.trim()} onClick={addBundle}>{l.saveBundle}</button>
    </div>
    <h3>{l.preview}</h3>
    <div className="pl-preview">{mode === 'scenario'
      ? [fields.productName, fields.sellingPoints, fields.price].filter(Boolean).join('\n')
      : makeBrief(cfg)}</div>
    {mode !== 'library' && <small>{mode === 'chat' ? l.chatHint : l.scenarioHint}</small>}
  </>;
}
