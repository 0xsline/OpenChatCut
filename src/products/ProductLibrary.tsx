import type { CSSProperties } from 'react';
import { Icon } from '../components/icons';
import { WorkflowDialog } from '../components/WorkflowDialog';
import { useLayoutEffect, useRef, useState } from 'react';
import { getLocale } from '../i18n/locale';
import { canQuote, cloneVariant, pointLines, newPoint, draftProduct, makeBrief, parseTransfer, scenarioValues, selectBundle,
  todayLocal, transfer, visibleProducts, type Product, type Seed, type Selection } from './catalog';
import { useProductCopy } from './copy';
import { fresh, list, remove, save } from './store';
import { addPictures, photoFile } from './photos';
import { ProductEditor } from './ProductEditor';
import { ProductPicker, type ProductMode } from './ProductPicker';
import './products.css';

type Props = {
  mode?: ProductMode;
  triggerStyle?: CSSProperties;
  disabled?: boolean;
  seed?: Seed;
  insert?: (args: { brief: string; fields: ReturnType<typeof scenarioValues>; photos: File[] }) => void | Promise<void>;
  importPhotos?: (files: File[]) => Promise<void>;
};

function download(item: Product) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([transfer(item)], { type: 'application/json' }));
  link.download = (item.sku || item.name).replace(/[^\p{L}\p{N}._ -]/gu, '_') + '.product.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function ProductLibrary(props: Props) {
  const l = useProductCopy();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="pl-trigger" style={props.triggerStyle} disabled={props.disabled} onClick={() => setOpen(true)}>
      <Icon name="bookOpen" size={13} /> {l.open}
    </button>
    {open && <LibraryDialog {...props} close={() => setOpen(false)} />}
  </>;
}

function LibraryDialog({ mode = 'library', disabled, seed, insert, importPhotos, close }: Props & { close: () => void }) {
  const l = useProductCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [price, setPrice] = useState(false);
  const [bulk, setBulk] = useState('');
  const [edit, setEdit] = useState<Product | null>(null);
  const [busy, setBusy] = useState(true);
  const [confirm, setConfirm] = useState<'delete' | 'discard' | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const zh = getLocale() === 'zh';
  const filtered = visibleProducts({ items, search });
  const current = filtered.find(row => row.id === selected);
  const cfg: Selection | null = current ? { product: current, ids, today: todayLocal(), withPrice: price, zh } : null;
  const tooLong = cfg && mode === 'scenario' && (ids.length > 3 || scenarioValues(cfg).sellingPoints.length > 500);

  function fail(err: unknown) {
    const code = err instanceof Error ? err.message : '';
    const errors: Record<string, string> = { invalid: l.invalid, name: l.nameError, date: l.date, point: l.point,
      photo: l.photo, sku: l.skuError, stale: l.stale, ambiguous: l.ambiguous, group: l.group, failed: l.failed };
    setError(err instanceof SyntaxError ? l.invalid : (Object.hasOwn(errors, code) ? errors[code] : l.storage));
  }
  function choose(row?: Product) {
    setSelected(row?.id ?? '');
    setIds(row?.points.filter(p => p.verified).map(p => p.id) ?? []);
    setPrice(false);
    setError('');
    setNote('');
    setConfirm(null);
    body.current?.scrollTo(0, 0);
  }
  // Close before React removes the dialog so the browser can restore its opener.
  useLayoutEffect(() => {
    const root = dialog.current!;
    root.showModal();
    let live = true;
    list().then(rows => {
      if (live) { setItems(rows); choose(rows[0]); }
    }).catch(() => { if (live) setError(l.storage); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; root.close(); };
  }, [l.storage]);

  async function perform(work: () => Promise<void>) {
    if (busy || disabled) return;
    setBusy(true);
    setNote('');
    setError('');
    try { await work(); } catch (err) { fail(err); } finally { setBusy(false); }
  }
  const start = (row: Product) => {
    setError('');
    setNote('');
    setBulk('');
    setEdit(row);
    body.current?.scrollTo(0, 0);
  };
  const persist = (row: Product) => void perform(async () => {
    const saved = await save(row);
    setItems(rows => [saved, ...rows.filter(r => r.id !== saved.id)]);
    if (edit) { setEdit(null); setSearch(''); choose(saved); }
    else setIds(selectBundle({ product: saved, ids }));
  });
  function applyProduct(action: 'copy' | 'insert' | 'images') {
    if (!cfg) return;
    void perform(async () => {
      const product = await fresh(cfg.product);
      if (!dialog.current?.open) return;
      const latest = { ...cfg, product, today: todayLocal() };
      if (cfg.withPrice && canQuote(cfg) !== canQuote(latest)) { setPrice(false); setError(l.priceChanged); return; }
      const brief = makeBrief(latest);
      if (action === 'copy') { await navigator.clipboard.writeText(brief); setNote(l.copied); return; }
      if (action === 'images' && importPhotos) {
        await importPhotos(product.photos.map(photoFile));
        setNote(l.mediaDone);
      } else if (insert) {
        await insert({ brief, fields: scenarioValues(latest), photos: mode === 'scenario' ? product.photos.map(photoFile) : [] });
        close();
      }
    });
  }
  function dismiss() {
    if (busy) return;
    if (confirm) setConfirm(null);
    else if (edit) setConfirm('discard');
    else close();
  }
  const accept = () => {
    if (confirm === 'discard') { setEdit(null); setConfirm(null); setError(''); setNote(''); return; }
    if (current) void perform(async () => {
      await remove(current);
      const remaining = items.filter(item => item.id !== current.id);
      setItems(remaining);
      setSearch('');
      choose(remaining[0]);
    });
  };
  const fromForm = () => void perform(async () => {
    const row = draftProduct(seed);
    if (seed?.images) row.photos = await addPictures({ existing: [], files: seed.images });
    start(row);
  });
  const addFile = (f: File) => void perform(async () => {
    if (f.size > 9 * 1024 * 1024) throw Error('invalid');
    const item = parseTransfer(await f.text());
    for (const photo of item.photos) {
      const image = new Image();
      image.src = photo.data;
      await image.decode().catch(() => { throw Error('photo'); });
    }
    start(item);
    setNote(l.newVariant);
  });
  return <WorkflowDialog ref={dialog} className="pl-dialog"
    title={edit ? (items.some(row => row.id === edit.id) ? l.edit : l.new) : l.open}
    hint={l.libraryOnly} closeLabel={l.close} dismiss={dismiss} busy={busy}>
    <fieldset disabled={busy || disabled} className="pl-main">
      {!edit && !confirm && <aside>
        <input aria-label={l.search} placeholder={l.search} type="search" value={search}
          onChange={e => { const text = e.target.value; setSearch(text); choose(visibleProducts({ items, search: text })[0]); }} />
        <div className="pl-row">
          <button type="button" className="pl-primary primary" onClick={() => start(draftProduct())}><Icon name="plus" size={13} />{l.new}</button>
          <button type="button" onClick={() => file.current?.click()}>{l.import}</button>
          <input ref={file} type="file" accept=".json,application/json" hidden
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) addFile(f); }} />
        </div>
        {seed && <button type="button" className="pl-seed" onClick={fromForm}>{l.fromForm}</button>}
        <div className="pl-list">{filtered.map(row => <button type="button" key={row.id} aria-pressed={row === current} onClick={() => choose(row)}>
          {row.photos.length > 0 && <img loading="lazy" alt="" src={row.photos[0].data} />}
          <span><strong>{row.name}</strong><small>{[row.sku, row.brand, row.points.filter(r => r.verified).length + '/' + row.points.length + ' ' + l.verified].filter(Boolean).join(' · ')}</small></span>
        </button>)}</div>
      </aside>}
      <div className="pl-body" ref={body}>
        {confirm ? <><h2>{confirm === 'delete' ? l.confirm : l.discard}</h2>
          {confirm === 'delete' && <p>{current?.name} · {l.deleteNote}</p>}</>
          : edit ? <ProductEditor bulk={bulk} setBulk={setBulk} value={edit} change={setEdit} busy={setBusy} fail={fail} />
          : current && cfg ? <>
            <div className="pl-row">
              <button type="button" onClick={() => start(current)}>{l.edit}</button>
              <button type="button" onClick={() => { start(cloneVariant(current)); setNote(l.newVariant); }}>{l.duplicate}</button>
              <button type="button" onClick={() => download(current)}>{l.export}</button>
              <button type="button" className="pl-quiet pl-delete" onClick={() => setConfirm('delete')}>{l.delete}</button>
            </div>
            <ProductPicker key={current.id} cfg={cfg} mode={mode} setIds={setIds} setPrice={setPrice} persist={persist}
              fail={fail} importPhotos={importPhotos ? () => applyProduct('images') : undefined} />
          </> : <div className="pl-empty"><h2>{busy ? l.load : search ? l.noResults : l.intro}</h2>
            {!busy && (search ? <button type="button" onClick={() => { setSearch(''); choose(items[0]); }}>{l.clear}</button> : <p>{l.start}</p>)}</div>}
      </div>
    </fieldset>
    <footer>
      {error || (tooLong && !edit && !confirm) ? <small className="pl-alert" role="alert">{error || l.maxScenario}</small>
        : <small role="status">{busy ? l.saving : note}</small>}
      <span className="pl-space" />
      {confirm ? <>
        <button type="button" key="back" autoFocus onClick={() => setConfirm(null)} disabled={busy}>{confirm === 'discard' ? l.back : l.cancel}</button>
        <button type="button" onClick={accept} className="pl-danger danger" disabled={busy || disabled}>{confirm === 'discard' ? l.discardButton : l.confirm}</button>
      </> : edit ? <>
        <button type="button" disabled={busy} onClick={dismiss}>{l.cancel}</button>
        <button type="button" className="pl-primary primary" disabled={busy || disabled} onClick={() => persist({ ...edit, points: edit.points.concat(pointLines(bulk).map(newPoint)) })}>{l.save}</button>
      </> : current && <>
        <button type="button" disabled={busy || disabled} onClick={() => applyProduct('copy')}>{l.copy}</button>
        {insert && <button type="button" className="pl-primary primary" disabled={busy || disabled || !!tooLong}
          onClick={() => applyProduct('insert')}>{mode === 'scenario' ? l.scenario : l.chat}</button>}
      </>}
    </footer>
  </WorkflowDialog>;
}
