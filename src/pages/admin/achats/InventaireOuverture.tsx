import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Check, ClipboardCheck, Info, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Empty, Kpi, Pill } from '@/components/immo/ImmoUi';
import { Notice, PageHeader } from '@/components/achats/AchatsUi';
import { errMsg, fcfa, num } from '@/lib/immo';
import { achatsGet, achatsSend } from '@/lib/achats';
import { cn } from '@/lib/utils';

type Row = { id: string; name: string; sku: string | null; stock: number; purchase_price: string; category_name: string | null; has_lots: boolean };
type Entry = { counted: string; cost: string };

// Inventaire d'ouverture : point de départ de la traçabilité, une seule fois par produit.
// Chaque produit compté reçoit un lot « Ouverture » au coût saisi ; l'écart avec le stock
// du système est enregistré comme mouvement d'inventaire.
export default function InventaireOuverture() {
  const nav = useNavigate();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('ALL');
  const [view, setView] = useState<'todo' | 'done' | 'all'>('todo');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    achatsGet<Row[]>('/stock/opening').then(setRows).catch((e) => { toast.error(errMsg(e)); setRows([]); });
  }, []);
  useEffect(load, [load]);

  const cats = useMemo(() => [...new Set((rows || []).map((r) => r.category_name || 'Sans catégorie'))], [rows]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || []).filter((r) =>
      (view === 'all' || (view === 'done' ? r.has_lots : !r.has_lots))
      && (cat === 'ALL' || (r.category_name || 'Sans catégorie') === cat)
      && (!s || r.name.toLowerCase().includes(s) || r.sku?.toLowerCase().includes(s)));
  }, [rows, q, cat, view]);

  const todo = (rows || []).filter((r) => !r.has_lots);
  const done = (rows || []).length - todo.length;
  const filled = todo.filter((r) => entries[r.id]?.counted !== undefined && entries[r.id].counted !== '');
  const set = (r: Row, patch: Partial<Entry>) => setEntries((e) => ({
    ...e, [r.id]: { counted: e[r.id]?.counted ?? '', cost: e[r.id]?.cost ?? String(Number(r.purchase_price) || ''), ...patch },
  }));
  // Reprend le stock du système pour les produits affichés pas encore saisis
  const keepShown = () => {
    const next = { ...entries };
    shown.filter((r) => !r.has_lots && !(next[r.id]?.counted)).forEach((r) => {
      next[r.id] = { counted: String(Math.max(0, r.stock)), cost: next[r.id]?.cost ?? String(Number(r.purchase_price) || '') };
    });
    setEntries(next);
  };

  const plan = filled.map((r) => {
    const e = entries[r.id];
    const counted = Math.floor(Number(e.counted));
    const cost = Number(e.cost);
    return { r, counted, cost, diff: counted - r.stock };
  });
  const invalid = plan.filter((p) => !Number.isFinite(p.counted) || p.counted < 0 || !Number.isFinite(p.cost) || p.cost < 0);
  const noCost = plan.filter((p) => p.counted > 0 && !(p.cost > 0));
  const gaps = plan.filter((p) => p.diff !== 0);
  const value = plan.reduce((s, p) => s + Math.max(0, p.counted) * (p.cost || 0), 0);

  const submit = async () => {
    setBusy(true);
    try {
      // Par paquets : une erreur n'annule que son paquet
      let total = 0;
      for (let i = 0; i < plan.length; i += 100) {
        const items = plan.slice(i, i + 100).map((p) => ({ product_id: p.r.id, counted: p.counted, unit_cost: p.cost || 0 }));
        const r = await achatsSend<{ done: number }>('POST', '/stock/opening', { items });
        total += r.done;
      }
      toast.success(`${total} produit(s) inventorié(s) : leur stock est maintenant tracé`);
      setEntries({}); setConfirm(false); load();
    } catch (e) { toast.error(errMsg(e)); load(); } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader
        back={{ to: '/admin/stock', label: 'Stock' }}
        icon={<ClipboardCheck className="h-6 w-6" />}
        title="Inventaire d'ouverture"
        subtitle="Comptez ce qui est réellement en magasin. C'est le point de départ de la traçabilité, une seule fois par produit."
        actions={<Button onClick={() => (plan.length ? setConfirm(true) : toast.error('Saisissez au moins une quantité comptée'))} disabled={!plan.length || invalid.length > 0}>
          <Check className="mr-2 h-4 w-4" />Valider le comptage{plan.length ? ` (${plan.length})` : ''}
        </Button>}
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Kpi label="Produits à inventorier" value={rows ? todo.length : '—'} tone={todo.length ? 'orange' : 'green'} sub={rows ? `${done} déjà fait(s)` : undefined} />
        <Kpi label="Saisis sur cette page" value={plan.length} tone="blue" sub={`${gaps.length} écart(s) avec le système`} />
        <Kpi label="Valeur du stock compté" value={fcfa(value)} sub="Quantité × coût unitaire saisi" />
      </div>

      <div className="mb-5">
        <Notice icon={<Info className="h-4 w-4" />} title="Comment faire">
          Saisissez la quantité comptée et le coût d'achat unitaire (F CFA). Le coût est prérempli avec le prix d'achat de la fiche produit.
          Un produit non saisi n'est pas touché : vous pouvez faire l'inventaire rayon par rayon, en plusieurs fois.
        </Notice>
      </div>

      <div className="mb-4 flex flex-wrap gap-2 rounded-xl border bg-white p-3 shadow-sm">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <Input className="pl-9" placeholder="Produit ou référence" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={cat} onValueChange={setCat}>
          <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Catégorie : toutes</SelectItem>
            {cats.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={view} onValueChange={(v) => setView(v as typeof view)}>
          <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todo">À inventorier</SelectItem><SelectItem value="done">Déjà faits</SelectItem><SelectItem value="all">Tous</SelectItem>
          </SelectContent>
        </Select>
        {view !== 'done' && <Button variant="outline" onClick={keepShown} title="Pour les produits affichés et pas encore saisis">Reprendre le stock du système</Button>}
      </div>

      {!rows ? <Skeleton className="h-64 rounded-xl" /> : shown.length === 0 ? (
        <Empty title={todo.length ? 'Aucun produit dans cette vue' : 'Inventaire terminé'} text={todo.length ? undefined : 'Tous les produits ont leur stock tracé. Les entrées passent désormais par les réceptions fournisseur.'}
          action={!todo.length ? <Button onClick={() => nav('/admin/stock')}>Retour au stock</Button> : undefined} />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500">
              <tr>
                <th className="p-3 font-medium">Produit</th><th className="p-3 font-medium">Catégorie</th>
                <th className="p-3 text-right font-medium">Stock système</th><th className="p-3 text-right font-medium">Compté</th>
                <th className="p-3 text-right font-medium">Écart</th><th className="p-3 text-right font-medium">Coût unitaire</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const e = entries[r.id];
                const counted = e?.counted ?? '';
                const diff = counted === '' ? null : Math.floor(Number(counted)) - r.stock;
                return (
                  <tr key={r.id} className={cn('border-t', r.has_lots && 'bg-gray-50 text-gray-500')}>
                    <td className="p-3"><p className="font-medium text-gray-900">{r.name}</p>{r.sku && <p className="text-xs text-gray-500">{r.sku}</p>}</td>
                    <td className="p-3 text-gray-600">{r.category_name || '—'}</td>
                    <td className={cn('p-3 text-right tabular-nums', r.stock < 0 && 'font-semibold text-red-600')}>{r.stock}</td>
                    {r.has_lots ? (
                      <td colSpan={3} className="p-3 text-right"><Pill tone="green"><Check className="h-3 w-3" />Inventorié</Pill></td>
                    ) : <>
                      <td className="p-3"><Input type="number" min={0} value={counted} placeholder={String(Math.max(0, r.stock))}
                        onChange={(ev) => set(r, { counted: ev.target.value })} className="ml-auto h-9 w-24 text-right" /></td>
                      <td className={cn('p-3 text-right font-semibold tabular-nums', diff == null ? 'text-gray-300' : diff > 0 ? 'text-emerald-600' : diff < 0 ? 'text-red-600' : 'text-gray-500')}>
                        {diff == null ? '—' : diff > 0 ? `+${diff}` : diff}
                      </td>
                      <td className="p-3"><Input type="number" min={0} value={e?.cost ?? String(Number(r.purchase_price) || '')} placeholder="0"
                        onChange={(ev) => set(r, { cost: ev.target.value })} className={cn('ml-auto h-9 w-28 text-right', counted !== '' && Number(counted) > 0 && !(Number(e?.cost) > 0) && 'border-orange-400')} /></td>
                    </>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={confirm} onOpenChange={(o) => !busy && setConfirm(o)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>Valider l'inventaire de {plan.length} produit(s)</DialogTitle></DialogHeader>
          <p className="text-sm text-gray-600">
            Le stock de ces produits prend la quantité comptée et devient tracé. <b>Cette étape ne se refait pas</b> : ensuite, les entrées passent par
            les réceptions fournisseur, et les corrections par un inventaire avec motif.
          </p>
          {gaps.length > 0 && (
            <div className="rounded-lg border">
              <p className="border-b bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-600">{gaps.length} écart(s) avec le système</p>
              <div className="max-h-56 divide-y overflow-y-auto text-sm">
                {gaps.map((p) => (
                  <div key={p.r.id} className="flex justify-between gap-3 px-3 py-1.5">
                    <span className="truncate">{p.r.name}</span>
                    <span className="whitespace-nowrap tabular-nums">{p.r.stock} → <b>{p.counted}</b> <span className={p.diff > 0 ? 'text-emerald-600' : 'text-red-600'}>({p.diff > 0 ? '+' : ''}{p.diff})</span></span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {noCost.length > 0 && (
            <Notice tone="orange" icon={<AlertTriangle className="h-4 w-4" />} title={`${noCost.length} produit(s) sans coût d'achat`}>
              Leur lot d'ouverture aura un coût de 0 F : la marge de ces articles sera fausse jusqu'au prochain achat. {noCost.slice(0, 5).map((p) => p.r.name).join(', ')}{noCost.length > 5 ? '…' : ''}
            </Notice>
          )}
          <p className="text-sm text-gray-600">Valeur du stock compté : <b>{fcfa(value)}</b> · {num(plan.reduce((s, p) => s + p.counted, 0))} article(s)</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={busy}>Retour</Button>
            <Button onClick={submit} disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Valider l'inventaire</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
