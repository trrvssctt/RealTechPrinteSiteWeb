// E16 · Stock : Produits · Stock bas · Inventaires
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronRight, ClipboardList, Loader2, Play, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { F, wGet, wSend, type Category, type InventorySummary, type ProductCard } from '@/lib/equipe';
import { Empty, Segmented, Sheet, btnPrimary } from '../ventes/ui';
import { Spinner } from '../ventes/EquipeVentes';
import { ProductThumb, ScanButton, StockPill } from './ui';

type View = 'produits' | 'bas' | 'inventaires';

export default function EquipeStock() {
  const [sp, setSp] = useSearchParams();
  const view = (['produits', 'bas', 'inventaires'].includes(sp.get('vue') || '') ? sp.get('vue') : 'produits') as View;
  const [counts, setCounts] = useState<{ low: number } | null>(null);
  useEffect(() => { wGet<{ low: number }>('/stock-counts').then(setCounts).catch(() => {}); }, []);
  return (
    <div className="flex flex-col gap-3">
      <h1 className="m-0 text-[22px] font-bold">Stock</h1>
      <Segmented<View> value={view} onChange={(v) => setSp(v === 'produits' ? {} : { vue: v }, { replace: true })}
        options={[{ id: 'produits', label: 'Produits' }, { id: 'bas', label: `Stock bas${counts?.low ? ` · ${counts.low}` : ''}` }, { id: 'inventaires', label: 'Inventaires' }]} />
      {view === 'inventaires' ? <Inventories /> : <Products low={view === 'bas'} />}
    </div>
  );
}

function Products({ low }: { low: boolean }) {
  const nav = useNavigate();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<ProductCard[] | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ limit: '100' });
      if (low) qs.set('tab', 'low');
      if (text.trim()) qs.set('q', text.trim());
      wGet<ProductCard[]>(`/products?${qs}`).then((r) => live && setRows(r)).catch((e) => toast.error(errMsg(e)));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [text, low]);

  // Code-barres : ouvre directement le produit si la référence est connue
  const scanned = async (code: string) => {
    try {
      const found = await wGet<ProductCard[]>(`/products?q=${encodeURIComponent(code)}&limit=5`);
      const exact = found.find((p) => (p.sku || '').toLowerCase() === code.toLowerCase());
      if (exact) return nav(`/equipe/stock/produit/${exact.id}`);
      setText(code);
      if (!found.length) toast.info(`Aucun produit avec la référence ${code}`);
    } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <>
      <div className="flex gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl border border-[#E4E7EC] bg-white px-3.5 py-3">
          <Search className="h-5 w-5 shrink-0 text-[#5B6472]" />
          <input value={text} onChange={(e) => setText(e.target.value)} type="search" placeholder="Nom ou référence" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
        </label>
        <ScanButton onCode={scanned} />
      </div>
      {!low && (
        <Link to="/equipe/stock/nouveau" className="flex items-center justify-center gap-2 rounded-2xl border-[1.5px] border-[#0B57D0] bg-white py-3.5 text-[16px] font-semibold text-[#0B57D0] no-underline">
          <Plus className="h-5 w-5" />Nouveau produit
        </Link>
      )}
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty>{low ? 'Aucun produit sous le seuil.' : 'Aucun produit trouvé.'}</Empty> : (
        <div className="flex flex-col gap-3">
          {rows.map((p) => (
            <Link key={p.id} to={`/equipe/stock/produit/${p.id}`} className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3.5 text-[#101828] no-underline">
              <ProductThumb name={p.name} url={p.image_url} />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[16px] font-bold">{p.name}</p>
                <p className="m-0 truncate text-[13px] text-[#5B6472]">{[p.sku, F(p.price)].filter(Boolean).join(' · ')}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <StockPill p={p} />
                  <span className="text-[14px] font-semibold">Stock : {p.stock}</span>
                  {p.delete_requested && <span className="text-xs font-semibold text-[#B42318]">Suppression demandée</span>}
                  {!p.image_url && <span className="text-xs text-[#98A2B3]">Sans photo</span>}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

// ─── Inventaires : en cours, démarrer, historique ───────────────────────────
function Inventories() {
  const [data, setData] = useState<{ open: InventorySummary[]; past: InventorySummary[] } | null>(null);
  const [start, setStart] = useState(false);
  useEffect(() => { wGet<{ open: InventorySummary[]; past: InventorySummary[] }>('/inventories').then(setData).catch((e) => toast.error(errMsg(e))); }, []);
  if (!data) return <Spinner />;
  return (
    <>
      {data.open.map((i) => (
        <Link key={i.id} to={`/equipe/stock/inventaire/${i.id}`} className="flex items-center gap-3 rounded-2xl border-2 border-[#0B57D0] bg-white p-4 text-[#101828] no-underline">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EAF1FE] text-[#0B57D0]"><Play className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate font-bold">{i.label}</p>
            <p className="m-0 text-[13px] text-[#5B6472]">En cours · {i.counted} sur {i.total} comptés</p>
          </div>
          <span className="text-sm font-semibold text-[#0B57D0]">Reprendre</span>
        </Link>
      ))}
      <button onClick={() => setStart(true)} className={btnPrimary}><ClipboardList className="h-5 w-5" />Démarrer un inventaire</button>
      <h2 className="m-0 mt-2 text-[17px] font-bold">Inventaires passés</h2>
      {data.past.length === 0 ? <Empty>Aucun inventaire terminé pour le moment.</Empty> : data.past.map((i) => (
        <Link key={i.id} to={`/equipe/stock/inventaire/${i.id}`} className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-4 text-[#101828] no-underline">
          <ClipboardList className="h-6 w-6 shrink-0 text-[#5B6472]" />
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate font-bold">{new Date(i.finished_at || i.started_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · {i.label}</p>
            <p className="m-0 text-[13px] text-[#5B6472]">
              {i.counted} compté(s) · {i.gaps} écart(s){i.waiting ? ` · ${i.waiting} chez le patron` : ''}{i.refused ? ` · ${i.refused} refusé(s)` : ''}{i.started_by_name ? ` · ${i.started_by_name}` : ''}
            </p>
          </div>
          <ChevronRight className="h-5 w-5 text-[#98A2B3]" />
        </Link>
      ))}
      <StartInventory open={start} onClose={() => setStart(false)} />
    </>
  );
}

export function StartInventory({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [scope, setScope] = useState<'all' | 'category' | 'products'>('category');
  const [cats, setCats] = useState<Category[] | null>(null);
  const [cat, setCat] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [found, setFound] = useState<ProductCard[]>([]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open && !cats) wGet<Category[]>('/categories').then(setCats).catch(() => setCats([])); }, [open, cats]);
  const search = useCallback(() => {
    wGet<ProductCard[]>(`/products?limit=20${text.trim() ? `&q=${encodeURIComponent(text.trim())}` : ''}`).then(setFound).catch(() => {});
  }, [text]);
  useEffect(() => { if (open && scope === 'products') { const t = setTimeout(search, 250); return () => clearTimeout(t); } }, [open, scope, search]);

  const go = async () => {
    if (scope === 'category' && !cat) return toast.error('Choisissez une catégorie');
    if (scope === 'products' && !Object.keys(picked).length) return toast.error('Choisissez au moins un produit');
    setBusy(true);
    try {
      const inv = await wSend<{ id: string }>('/inventories', { scope, category_id: cat, product_ids: Object.keys(picked) });
      nav(`/equipe/stock/inventaire/${inv.id}`);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const opt = (id: typeof scope, title: string, hint: string) => (
    <button key={id} onClick={() => setScope(id)} className={cn('flex items-center gap-3 rounded-2xl border bg-white p-3.5 text-left', scope === id ? 'border-2 border-[#0B57D0]' : 'border-[#E4E7EC]')}>
      <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2', scope === id ? 'border-[#0B57D0]' : 'border-[#98A2B3]')}>{scope === id && <span className="h-3 w-3 rounded-full bg-[#0B57D0]" />}</span>
      <span><span className="block font-semibold">{title}</span><span className="text-[13px] text-[#5B6472]">{hint}</span></span>
    </button>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Démarrer un inventaire" subtitle="Vous pourrez reprendre plus tard">
      <div className="flex flex-col gap-2.5 pb-2">
        {opt('category', 'Une catégorie', 'Par exemple les encres DTF')}
        {scope === 'category' && (
          <select value={cat ?? ''} onChange={(e) => setCat(Number(e.target.value) || null)} className="rounded-xl border border-[#D0D5DD] bg-white px-3 py-3 text-[16px]">
            <option value="">Choisir une catégorie</option>
            {(cats || []).map((c) => <option key={c.id} value={c.id}>{c.name} · {c.products} produit(s)</option>)}
          </select>
        )}
        {opt('products', 'Les produits choisis', 'Quelques produits seulement')}
        {scope === 'products' && (
          <div className="flex flex-col gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Chercher un produit" className="rounded-xl border border-[#D0D5DD] px-3 py-3 text-[16px]" />
            <div className="max-h-56 overflow-y-auto rounded-xl border border-[#E4E7EC]">
              {found.map((p) => {
                const on = !!picked[p.id];
                return (
                  <button key={p.id} onClick={() => setPicked((m) => { const n = { ...m }; if (on) delete n[p.id]; else n[p.id] = p.name; return n; })}
                    className="flex w-full items-center gap-2 border-b border-[#F2F4F7] px-3 py-2.5 text-left last:border-0">
                    <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded border', on ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#98A2B3]')}>{on && <Check className="h-3.5 w-3.5" />}</span>
                    <span className="flex-1 truncate text-[15px]">{p.name}</span><span className="text-xs text-[#5B6472]">{p.stock}</span>
                  </button>
                );
              })}
            </div>
            {Object.keys(picked).length > 0 && <p className="m-0 text-sm text-[#5B6472]">{Object.keys(picked).length} produit(s) choisi(s)</p>}
          </div>
        )}
        {opt('all', 'Tout le stock', 'Tous les produits, un par un')}
        <button className={cn(btnPrimary, 'mt-1')} disabled={busy} onClick={go}>{busy && <Loader2 className="h-5 w-5 animate-spin" />}Commencer le comptage</button>
      </div>
    </Sheet>
  );
}
