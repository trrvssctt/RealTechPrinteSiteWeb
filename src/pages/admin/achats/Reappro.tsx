import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Info, Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Avatar, Empty, Pill } from '@/components/immo/ImmoUi';
import { PageHeader } from '@/components/achats/AchatsUi';
import { errMsg, fcfa, num } from '@/lib/immo';
import { achatsGet, inCurrency, termsText, type ReorderRow, type Supplier } from '@/lib/achats';
import { REORDER_DRAFT_KEY, type ReorderDraft } from './BonForm';

type RowPick = { checked: boolean; qty: string; supplier: string };

export default function Reappro() {
  const nav = useNavigate();
  const [rows, setRows] = useState<ReorderRow[] | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [picks, setPicks] = useState<Record<string, RowPick>>({});

  useEffect(() => {
    achatsGet<ReorderRow[]>('/reorder').then((r) => {
      setRows(r);
      setPicks(Object.fromEntries(r.map((x) => [x.product_id, { checked: !!x.supplier_id, qty: String(Math.max(1, x.suggested - x.on_order)), supplier: x.supplier_id || '' }])));
    }).catch((e) => { toast.error(errMsg(e)); setRows([]); });
    achatsGet<Supplier[]>('/suppliers').then((s) => setSuppliers(s.filter((x) => x.status === 'ACTIF'))).catch(() => {});
  }, []);

  const groups = useMemo(() => {
    const m = new Map<string, ReorderRow[]>();
    (rows || []).forEach((r) => {
      const k = r.supplier_id || '';
      m.set(k, [...(m.get(k) || []), r]);
    });
    return [...m.entries()].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1));
  }, [rows]);
  const out = (rows || []).filter((r) => r.stock <= 0);
  const set = (id: string, patch: Partial<RowPick>) => setPicks({ ...picks, [id]: { ...picks[id], ...patch } });

  const create = (supplierId: string, items: ReorderRow[]) => {
    const chosen = items.filter((r) => picks[r.product_id]?.checked && Number(picks[r.product_id].qty) > 0);
    if (!chosen.length) return toast.error('Cochez au moins un produit');
    // Sans fournisseur principal : un bon par fournisseur choisi, on prend le premier
    const target = supplierId || picks[chosen[0].product_id].supplier;
    if (!target) return toast.error('Choisissez un fournisseur pour chaque produit coché');
    const forTarget = supplierId ? chosen : chosen.filter((r) => picks[r.product_id].supplier === target);
    if (!supplierId && forTarget.length < chosen.length) toast.info('Un bon par fournisseur : refaites l\'opération pour les autres produits.');
    const draft: ReorderDraft = {
      supplier_id: target,
      lines: forTarget.map((r) => ({
        product_id: r.product_id, label: r.name, quantity: Math.floor(Number(picks[r.product_id].qty)),
        unit_price: supplierId && r.last_price != null ? Number(r.last_price) : null, supplier_ref: supplierId ? r.supplier_ref : null,
      })),
    };
    sessionStorage.setItem(REORDER_DRAFT_KEY, JSON.stringify(draft));
    nav('/admin/achats/nouveau?from=reorder');
  };

  return (
    <div>
      <PageHeader
        icon={<RefreshCw className="h-6 w-6" />}
        title="Réapprovisionnement"
        subtitle={rows ? `${rows.length} produit(s) sous leur seuil d'alerte, groupés par fournisseur principal` : undefined}
        actions={<Button variant="outline" onClick={() => nav('/admin/stock')}>Paramétrer les seuils</Button>}
      />

      {out.length > 0 && (
        <div className="mb-5 flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">{out.length} produit(s) en rupture : {out.slice(0, 4).map((r) => r.name).join(', ')}{out.length > 4 ? '…' : ''}</p>
            <p>Pensez à un fournisseur local en dépannage si le délai habituel est long.</p>
          </div>
        </div>
      )}

      {!rows ? <Skeleton className="h-64 rounded-xl" /> : rows.length === 0 ? (
        <Empty title="Tout le stock est au-dessus des seuils" text="Les produits apparaîtront ici dès qu'ils passent sous leur seuil d'alerte." />
      ) : (
        <div className="space-y-5">
          {groups.map(([sid, items]) => {
            const sup = suppliers.find((s) => s.id === sid);
            const estimate = items.reduce((s, r) => {
              const p = picks[r.product_id];
              return s + (p?.checked && r.last_cost != null ? Number(r.last_cost) * (Number(p.qty) || 0) : 0);
            }, 0);
            return (
              <section key={sid || 'none'} className="rounded-xl border bg-white p-5 shadow-sm">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {sid ? <Avatar name={items[0].supplier_name} className="bg-none bg-emerald-50 text-emerald-700" />
                      : <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100"><Info className="h-4 w-4 text-gray-500" /></div>}
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900">{sid ? items[0].supplier_name : 'Sans fournisseur principal'}</h2>
                      <p className="text-sm text-gray-500">
                        {sid ? [sup && termsText(sup), sup?.lead_days != null && `livre en ${sup.lead_days} jours`].filter(Boolean).join(' · ')
                          : 'Choisissez un fournisseur pour chaque produit avant de commander'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {sid && estimate > 0 && <span className="text-sm text-gray-500">Estimé : <b className="text-gray-900">{fcfa(estimate)}</b></span>}
                    <Button onClick={() => create(sid, items)}><Plus className="mr-2 h-4 w-4" />Créer le bon de commande</Button>
                  </div>
                </div>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-left text-xs text-gray-500">
                      <tr>
                        <th className="p-3 font-medium">Produit</th><th className="p-3 text-right font-medium">Stock</th><th className="p-3 text-right font-medium">Seuil</th>
                        <th className="p-3 text-right font-medium">Déjà commandé</th><th className="p-3 text-right font-medium">À commander</th>
                        {sid ? <><th className="p-3 text-right font-medium">Dernier prix</th><th className="p-3 text-right font-medium">Montant estimé</th></>
                          : <th className="p-3 font-medium">Fournisseur</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((r) => {
                        const p = picks[r.product_id] || { checked: false, qty: '1', supplier: '' };
                        return (
                          <tr key={r.product_id} className="border-t">
                            <td className="p-3">
                              <label className="flex items-center gap-3">
                                <Checkbox checked={p.checked} onCheckedChange={(v) => set(r.product_id, { checked: !!v })} />
                                <span className="font-medium text-gray-900">{r.name}</span>
                              </label>
                            </td>
                            <td className="p-3 text-right whitespace-nowrap">
                              <span className="font-semibold text-red-600">{r.stock}</span>
                              {r.stock <= 0 && <Pill tone="red" className="ml-2"><AlertTriangle className="h-3 w-3" />Rupture</Pill>}
                            </td>
                            <td className="p-3 text-right tabular-nums">{r.threshold}</td>
                            <td className="p-3 text-right tabular-nums text-gray-500">{r.on_order || '—'}</td>
                            <td className="p-3"><Input type="number" min={1} value={p.qty} onChange={(e) => set(r.product_id, { qty: e.target.value })} className="ml-auto h-9 w-20 text-right" /></td>
                            {sid ? <>
                              <td className="p-3 text-right tabular-nums whitespace-nowrap">{r.last_price != null ? inCurrency(r.last_price, r.last_currency || 'XOF') : '—'}</td>
                              <td className="p-3 text-right font-semibold tabular-nums">{r.last_cost != null ? num(Number(r.last_cost) * (Number(p.qty) || 0)) : '—'}</td>
                            </> : (
                              <td className="p-3">
                                <Select value={p.supplier} onValueChange={(v) => set(r.product_id, { supplier: v, checked: true })}>
                                  <SelectTrigger className="h-9 w-[200px]"><SelectValue placeholder="Choisir…" /></SelectTrigger>
                                  <SelectContent>{suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                                </Select>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
