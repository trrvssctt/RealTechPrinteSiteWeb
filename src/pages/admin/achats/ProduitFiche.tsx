import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Box, Info, LineChart as LineIcon, Loader2, Package, Plus, Receipt, ShoppingCart, Star } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Kpi, Pill, StatusPill } from '@/components/immo/ImmoUi';
import { Card, Field, Notice, PageHeader } from '@/components/achats/AchatsUi';
import { dateFr, errMsg, fcfa, num } from '@/lib/immo';
import {
  achatsGet, achatsSend, CURRENCY_LABEL, inCurrency, KIND, termsText,
  type Currency, type PaymentTerms, type Supplier, type SupplierKind,
} from '@/lib/achats';
import { REORDER_DRAFT_KEY, type ReorderDraft } from './BonForm';
import { cn } from '@/lib/utils';

type TraceSupplier = {
  id: string; supplier_id: string; supplier_name: string; kind: SupplierKind; payment_terms: PaymentTerms; credit_days: number | null;
  deposit_pct: string | null; lead_days: number | null; real_lead_days: number | null; supplier_ref: string | null;
  last_price: string | null; last_currency: Currency | null; last_cost: string | null; last_date: string | null; is_primary: boolean;
};
type Lot = {
  id: string; source: 'RECEPTION' | 'OUVERTURE' | 'INVENTAIRE'; supplier_name: string | null; purchase_order_id: string | null;
  purchase_order_number: string | null; received_on: string; qty_initial: number; qty_remaining: number; unit_cost: string;
  delivery_note_ref: string | null;
};
type PriceRow = {
  received_on: string; supplier_name: string; purchase_order_id: string; purchase_order_number: string; currency: Currency;
  unit_price: string; unit_cost: string; qty_received: number;
};
type Trace = {
  id: string; name: string; sku: string | null; price: string; purchase_price: string | null; stock: number; threshold: number | null;
  category_name: string | null; suppliers: TraceSupplier[]; lots: Lot[]; price_history: PriceRow[];
  lot_qty: number; untracked_qty: number;
};
const LOT_SOURCE: Record<Lot['source'], [string, 'blue' | 'gray' | 'amber']> = {
  RECEPTION: ['Réception', 'blue'], OUVERTURE: ["Inventaire d'ouverture", 'gray'], INVENTAIRE: ['Correction d\'inventaire', 'amber'],
};
// Une couleur par fournisseur sur la courbe (ordre fixe)
const SERIES = ['#2563eb', '#7c3aed', '#059669', '#ea580c', '#db2777', '#0891b2'];

export default function ProduitFiche() {
  const { id } = useParams();
  const nav = useNavigate();
  const [p, setP] = useState<Trace | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => { achatsGet<Trace>(`/products/${id}/trace`).then(setP).catch((e) => setError(errMsg(e))); }, [id]);
  useEffect(load, [load]);

  // Courbe : coût de revient à chaque réception, sur 12 mois, une série par fournisseur
  const chart = useMemo(() => {
    if (!p) return { data: [], names: [] as string[] };
    const from = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
    const rows = p.price_history.filter((h) => h.received_on >= from).slice().reverse();
    const names = [...new Set(rows.map((h) => h.supplier_name))];
    const data = rows.map((h) => ({ date: h.received_on, [h.supplier_name]: Math.round(Number(h.unit_cost)) }));
    return { data, names };
  }, [p]);

  if (error) return <Notice tone="orange" icon={<AlertTriangle className="h-4 w-4" />} title="Fiche indisponible">{error}</Notice>;
  if (!p) return <Skeleton className="h-96 rounded-xl" />;

  const threshold = p.threshold ?? 5;
  const cost = Number(p.purchase_price) || 0;
  const price = Number(p.price) || 0;
  const margin = price - cost;
  const primary = p.suppliers.find((s) => s.is_primary);
  const withCost = p.suppliers.filter((s) => Number(s.last_cost) > 0);
  const cheapest = withCost.sort((a, b) => Number(a.last_cost) - Number(b.last_cost))[0];
  const lotsLeft = p.lots.filter((l) => l.qty_remaining > 0);
  const stockState = p.stock <= 0 ? ['En rupture', 'red'] : p.stock <= threshold ? ['En stock bas', 'orange'] : ['En stock', 'green'];

  const setPrimary = async (s: TraceSupplier) => {
    try { await achatsSend('POST', `/supplier-products/${s.id}/primary`); toast.success(`${s.supplier_name} devient le fournisseur principal`); load(); } catch (e) { toast.error(errMsg(e)); }
  };
  const order = () => {
    if (!primary) { nav('/admin/achats/nouveau'); return; }
    const qty = Math.max(1, threshold * 2 - p.stock);
    const draft: ReorderDraft = {
      supplier_id: primary.supplier_id,
      lines: [{ product_id: p.id, label: p.name, quantity: qty, unit_price: primary.last_price != null ? Number(primary.last_price) : null, supplier_ref: primary.supplier_ref }],
    };
    sessionStorage.setItem(REORDER_DRAFT_KEY, JSON.stringify(draft));
    nav('/admin/achats/nouveau?from=reorder');
  };

  return (
    <div>
      <PageHeader
        back={{ to: '/admin/products', label: 'Produits' }}
        icon={<Package className="h-6 w-6" />}
        title={p.name}
        badges={<Pill tone={stockState[1] as 'red' | 'orange' | 'green'}>{stockState[0]}</Pill>}
        subtitle={[p.sku && `SKU ${p.sku}`, p.category_name, primary && `fournisseur principal : ${primary.supplier_name}`].filter(Boolean).join(' · ')}
        actions={<>
          <Button variant="outline" onClick={() => nav('/admin/products')}>Modifier</Button>
          <Button onClick={order}><Plus className="mr-2 h-4 w-4" />Commander</Button>
        </>}
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Prix de vente" value={fcfa(price)} icon={<ShoppingCart className="h-5 w-5" />} tone="ink" sub="Prix public" />
        <Kpi label="Coût de revient" value={cost ? fcfa(cost) : '—'} tone="blue" icon={<Receipt className="h-5 w-5" />} sub="Coût moyen pondéré du stock" />
        <Kpi label="Marge unitaire" value={cost ? fcfa(margin) : '—'} tone={margin < 0 ? 'red' : 'green'} icon={<LineIcon className="h-5 w-5" />}
          sub={cost && price ? `${Math.round((margin / price) * 100)} % du prix de vente` : 'Coût inconnu'} />
        <Kpi label="Stock" value={p.stock} tone={p.stock <= threshold ? 'red' : 'ink'} icon={<Box className="h-5 w-5" />} sub={`Seuil d'alerte : ${threshold}`} />
      </div>

      <Card title="Fournisseurs" className="mb-5" right={<Button variant="secondary" onClick={() => setAdding(true)}><Plus className="mr-1 h-4 w-4" />Ajouter un fournisseur</Button>}>
        {p.suppliers.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-gray-500">Aucun fournisseur connu. Le premier fournisseur réceptionné devient le principal.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr><th className="p-3 font-medium">Fournisseur</th><th className="p-3 font-medium">Référence</th><th className="p-3 text-right font-medium">Dernier prix</th>
                  <th className="p-3 text-right font-medium">Coût de revient</th><th className="p-3 text-right font-medium">Délai réel</th><th className="p-3 font-medium">Principal</th></tr>
              </thead>
              <tbody>
                {p.suppliers.map((s) => (
                  <tr key={s.id} className="border-t">
                    <td className="p-3">
                      <Link to={`/admin/fournisseurs/${s.supplier_id}`} className="font-medium text-gray-900 hover:underline">{s.supplier_name}</Link>
                      <p className="text-xs text-gray-500">{KIND[s.kind][0]} · {termsText(s).toLowerCase()}</p>
                    </td>
                    <td className="p-3">{s.supplier_ref || '—'}</td>
                    <td className="p-3 text-right tabular-nums whitespace-nowrap">
                      {s.last_price != null ? inCurrency(s.last_price, s.last_currency || 'XOF') : '—'}
                      {s.last_date && <span className="block text-xs text-gray-500">{dateFr(s.last_date)}</span>}
                    </td>
                    <td className={cn('p-3 text-right font-semibold tabular-nums', cheapest?.id === s.id && withCost.length > 1 && 'text-emerald-700')}>{s.last_cost != null ? num(s.last_cost) : '—'}</td>
                    <td className="p-3 text-right whitespace-nowrap">
                      {s.real_lead_days != null ? `${s.real_lead_days} jours` : s.lead_days != null ? <span className="text-gray-500">{s.lead_days} j annoncés</span> : '—'}
                    </td>
                    <td className="p-3">
                      {s.is_primary ? <Pill tone="amber"><Star className="h-3 w-3 fill-current" />Principal</Pill>
                        : <Button size="sm" variant="outline" onClick={() => setPrimary(s)}>Définir principal</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {cheapest && primary && cheapest.id !== primary.id && withCost.length > 1 && (
          <div className="mt-4">
            <Notice icon={<Info className="h-4 w-4" />} title={`Le moins cher frais compris : ${cheapest.supplier_name} (${fcfa(cheapest.last_cost)})`}>
              {cheapest.real_lead_days != null || cheapest.lead_days != null
                ? `Mais ${cheapest.real_lead_days ?? cheapest.lead_days} jours de délai${cheapest.real_lead_days != null ? ' réel' : ' annoncé'}, contre ${primary.real_lead_days ?? primary.lead_days ?? '?'} pour ${primary.supplier_name}. À vous de choisir le principal selon l'urgence du réassort.`
                : `${primary.supplier_name} est le principal à ${fcfa(primary.last_cost)}.`}
            </Notice>
          </div>
        )}
      </Card>

      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <Card title="Coût de revient sur 12 mois" right={<span className="text-sm text-gray-500">F CFA par unité, à chaque réception</span>}>
          {chart.data.length < 1 ? (
            <p className="py-10 text-center text-sm text-gray-500">Aucune réception sur 12 mois.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chart.data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#e5e7eb" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(d) => dateFr(d, { day: 'numeric', month: 'short' })} tick={{ fontSize: 12, fill: '#6b7280' }} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)} k` : String(v))} tick={{ fontSize: 12, fill: '#6b7280' }} tickLine={false} axisLine={false} width={48} />
                  <Tooltip formatter={(v: number, n: string) => [fcfa(v), n]} labelFormatter={(d) => dateFr(String(d))} />
                  {chart.names.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
                  {chart.names.map((n, i) => (
                    <Line key={n} type="monotone" dataKey={n} stroke={SERIES[i % SERIES.length]} strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="D'où vient le stock" right={<span className="text-sm text-gray-500">Lots encore en magasin, du plus ancien au plus récent</span>}>
          {p.untracked_qty > 0 && (
            <div className="mb-3"><Notice tone="orange" icon={<AlertTriangle className="h-4 w-4" />} title={`${p.untracked_qty} unité(s) sans origine`}>
              Stock antérieur au suivi par lots. Faites l'inventaire d'ouverture de ce produit pour le rattacher.
            </Notice></div>
          )}
          {lotsLeft.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">Aucun lot en stock.</p> : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-500">
                  <tr><th className="p-3 font-medium">Reçu le</th><th className="p-3 font-medium">Origine</th><th className="p-3 text-right font-medium">Reste</th><th className="p-3 text-right font-medium">Coût</th></tr>
                </thead>
                <tbody>
                  {lotsLeft.slice().reverse().map((l) => (
                    <tr key={l.id} className="border-t">
                      <td className="p-3 whitespace-nowrap">{dateFr(l.received_on)}</td>
                      <td className="p-3">
                        {l.source === 'RECEPTION' ? (
                          <><span className="font-medium text-gray-900">{l.supplier_name}</span>
                            {l.purchase_order_id && <Link to={`/admin/achats/${l.purchase_order_id}`} className="ml-2 text-xs font-semibold text-blue-700">{l.purchase_order_number}</Link>}
                            {l.delivery_note_ref && <span className="block text-xs text-gray-500">BL {l.delivery_note_ref}</span>}</>
                        ) : <StatusPill map={LOT_SOURCE} value={l.source} />}
                      </td>
                      <td className="p-3 text-right tabular-nums">{l.qty_remaining}<span className="text-gray-400"> / {l.qty_initial}</span></td>
                      <td className="p-3 text-right tabular-nums">{num(l.unit_cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card title="Historique des prix (à chaque réception)">
        {p.price_history.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">Aucune réception fournisseur pour ce produit.</p> : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr><th className="p-3 font-medium">Date</th><th className="p-3 font-medium">Fournisseur</th><th className="p-3 font-medium">Bon</th>
                  <th className="p-3 text-right font-medium">Quantité</th><th className="p-3 text-right font-medium">Prix d'achat</th><th className="p-3 text-right font-medium">Coût de revient</th></tr>
              </thead>
              <tbody>
                {p.price_history.map((h, i) => (
                  <tr key={i} className="border-t">
                    <td className="p-3 whitespace-nowrap">{dateFr(h.received_on)}</td>
                    <td className="p-3">{h.supplier_name}</td>
                    <td className="p-3"><Link to={`/admin/achats/${h.purchase_order_id}`} className="font-medium text-blue-700 underline">{h.purchase_order_number}</Link></td>
                    <td className="p-3 text-right tabular-nums">{h.qty_received}</td>
                    <td className="p-3 text-right tabular-nums whitespace-nowrap">{inCurrency(h.unit_price, h.currency)}{h.currency !== 'XOF' && <span className="text-gray-500"> · {CURRENCY_LABEL[h.currency]}</span>}</td>
                    <td className="p-3 text-right font-semibold tabular-nums">{num(h.unit_cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {adding && <AddSupplierDialog productId={p.id} known={p.suppliers.map((s) => s.supplier_id)} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function AddSupplierDialog({ productId, known, onClose, onSaved }: { productId: string; known: string[]; onClose: () => void; onSaved: () => void }) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [ref, setRef] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { achatsGet<Supplier[]>('/suppliers').then((s) => setSuppliers(s.filter((x) => x.status === 'ACTIF' && !known.includes(x.id)))).catch(() => {}); }, [known]);
  const sup = suppliers.find((s) => s.id === supplierId);
  const save = async () => {
    if (!supplierId) return toast.error('Choisissez un fournisseur');
    setBusy(true);
    try {
      await achatsSend('POST', '/supplier-products', { supplier_id: supplierId, product_id: productId, supplier_ref: ref, last_price: price || null, last_currency: sup?.currency });
      toast.success('Fournisseur ajouté'); onSaved();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Ajouter un fournisseur</DialogTitle></DialogHeader>
        <Field label="Fournisseur *">
          <Select value={supplierId} onValueChange={setSupplierId}>
            <SelectTrigger><SelectValue placeholder="Choisir…" /></SelectTrigger>
            <SelectContent>{suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Réf. chez le fournisseur"><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
          <Field label={`Prix connu${sup ? ` (${CURRENCY_LABEL[sup.currency]})` : ''}`}><Input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Ajouter</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
