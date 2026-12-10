import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, ClipboardList, Info, Loader2, Plus, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Pill, StatusPill } from '@/components/immo/ImmoUi';
import { Card, Field, Notice, PageHeader, Segmented } from '@/components/achats/AchatsUi';
import { ProductPicker } from '@/components/achats/Pickers';
import { errMsg, fcfa, num, todayIso } from '@/lib/immo';
import {
  achatsGet, achatsSend, CURRENCY_LABEL, CURRENCY_SYMBOL, inCurrency, KIND, loadCatalog, PO_STATUS, termsText, useIsAdmin,
  type CatalogProduct, type Currency, type PurchaseOrder, type Supplier, type SupplierProduct,
} from '@/lib/achats';

type Line = { key: string; product_id: string | null; label: string; supplier_ref: string; quantity: string; unit_price: string };
// Lignes préparées par la page Réapprovisionnement
export const REORDER_DRAFT_KEY = 'achats.reorderDraft';
export type ReorderDraft = { supplier_id: string; lines: { product_id: string; label: string; quantity: number; unit_price: number | null; supplier_ref: string | null }[] };

const key = () => Math.random().toString(36).slice(2);
const n = (v: string | number | null | undefined) => Number(v) || 0;

export default function BonForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const isAdmin = useIsAdmin();
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [prices, setPrices] = useState<Pick<SupplierProduct, 'product_id' | 'supplier_ref' | 'last_price' | 'last_currency'>[]>([]);
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [loaded, setLoaded] = useState(!id);
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null);
  const [picker, setPicker] = useState(false);

  const [supplierId, setSupplierId] = useState(params.get('supplier') || '');
  const [company, setCompany] = useState<'realtech' | 'albouraq'>('realtech');
  const [orderDate, setOrderDate] = useState(todayIso());
  const [expected, setExpected] = useState('');
  const [currency, setCurrency] = useState<Currency>('XOF');
  const [rate, setRate] = useState('1');
  const [fees, setFees] = useState({ fees_transport: '', fees_customs: '', fees_forwarder: '', fees_other: '' });
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);

  useEffect(() => {
    achatsGet<Supplier[]>('/suppliers').then(setSuppliers).catch((e) => toast.error(errMsg(e)));
    loadCatalog().then(setCatalog).catch(() => {});
  }, []);

  // Modification d'un brouillon
  useEffect(() => {
    if (!id) return;
    achatsGet<PurchaseOrder>(`/orders/${id}`).then((p) => {
      if (p.status !== 'BROUILLON') { toast.error('Seul un brouillon peut être modifié'); nav(`/admin/achats/${id}`, { replace: true }); return; }
      setPo(p); setSupplierId(p.supplier_id); setCompany(p.company); setOrderDate(p.order_date); setExpected(p.expected_date || '');
      setCurrency(p.currency); setRate(String(Number(p.exchange_rate)));
      setFees({ fees_transport: n(p.fees_transport) ? String(n(p.fees_transport)) : '', fees_customs: n(p.fees_customs) ? String(n(p.fees_customs)) : '',
        fees_forwarder: n(p.fees_forwarder) ? String(n(p.fees_forwarder)) : '', fees_other: n(p.fees_other) ? String(n(p.fees_other)) : '' });
      setNotes(p.notes || '');
      setLines(p.lines.map((l) => ({ key: key(), product_id: l.product_id, label: l.label, supplier_ref: l.supplier_ref || '', quantity: String(l.quantity), unit_price: String(Number(l.unit_price)) })));
      setLoaded(true);
    }).catch((e) => toast.error(errMsg(e)));
  }, [id, nav]);

  // Préremplissage depuis le réapprovisionnement
  useEffect(() => {
    if (id || params.get('from') !== 'reorder') return;
    try {
      const d = JSON.parse(sessionStorage.getItem(REORDER_DRAFT_KEY) || 'null') as ReorderDraft | null;
      if (!d) return;
      sessionStorage.removeItem(REORDER_DRAFT_KEY);
      setSupplierId(d.supplier_id);
      setLines(d.lines.map((l) => ({ key: key(), product_id: l.product_id, label: l.label, supplier_ref: l.supplier_ref || '', quantity: String(l.quantity), unit_price: l.unit_price != null ? String(l.unit_price) : '' })));
    } catch { /* brouillon illisible : ignoré */ }
  }, [id, params]);

  const supplier = suppliers?.find((s) => s.id === supplierId) || null;

  // Fournisseur choisi : devise, société, délai et derniers prix
  useEffect(() => {
    if (!supplier) return;
    achatsGet<typeof prices>(`/suppliers/${supplier.id}/prices`).then(setPrices).catch(() => setPrices([]));
    if (po && po.supplier_id === supplier.id) return;
    setCurrency(supplier.currency);
    if (supplier.currency === 'XOF') setRate('1');
    if (supplier.company !== 'both') setCompany(supplier.company);
    if (supplier.lead_days != null && !expected) {
      const d = new Date(`${orderDate}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + supplier.lead_days);
      setExpected(d.toISOString().slice(0, 10));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplier?.id]);

  // Prix vides complétés par le dernier prix connu
  useEffect(() => {
    if (!prices.length) return;
    setLines((ls) => ls.map((l) => {
      const p = l.product_id && prices.find((x) => x.product_id === l.product_id);
      if (!p) return l;
      return { ...l, unit_price: l.unit_price || (p.last_price != null && (p.last_currency || currency) === currency ? String(Number(p.last_price)) : ''), supplier_ref: l.supplier_ref || p.supplier_ref || '' };
    }));
  }, [prices, currency]);

  const r = currency === 'XOF' ? 1 : n(rate);
  const totals = useMemo(() => {
    const feeTotal = n(fees.fees_transport) + n(fees.fees_customs) + n(fees.fees_forwarder) + n(fees.fees_other);
    const valid = lines.filter((l) => n(l.quantity) > 0);
    const subtotal = valid.reduce((s, l) => s + n(l.quantity) * n(l.unit_price), 0);
    const subXof = subtotal * r;
    const qtyTotal = valid.reduce((s, l) => s + n(l.quantity), 0) || 1;
    const costs = valid.map((l) => {
      const lineXof = n(l.quantity) * n(l.unit_price) * r;
      const share = subXof > 0 ? lineXof / subXof : n(l.quantity) / qtyTotal;
      return { key: l.key, label: l.label, cost: (lineXof + feeTotal * share) / n(l.quantity) };
    });
    return { feeTotal, subtotal, subXof, total: subXof + feeTotal, costs };
  }, [lines, fees, r]);

  const threshold = po?.approval_threshold ?? 1_000_000;
  const needsApproval = totals.total >= threshold && isAdmin === false;

  const addProduct = (p: CatalogProduct) => {
    if (lines.some((l) => l.product_id === p.id)) { toast.info(`${p.name} est déjà sur le bon`); return; }
    const known = prices.find((x) => x.product_id === p.id);
    setLines([...lines, {
      key: key(), product_id: p.id, label: p.name, supplier_ref: known?.supplier_ref || '', quantity: '1',
      unit_price: known?.last_price != null && (known.last_currency || currency) === currency ? String(Number(known.last_price)) : '',
    }]);
  };
  const setLine = (k: string, patch: Partial<Line>) => setLines(lines.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  const save = async (submit: boolean) => {
    if (!supplierId) return toast.error('Choisissez un fournisseur');
    if (!lines.length) return toast.error('Ajoutez au moins une ligne');
    if (lines.some((l) => !l.label.trim())) return toast.error("Nom de l'article manquant");
    if (lines.some((l) => n(l.quantity) <= 0)) return toast.error('Quantité invalide');
    if (lines.some((l) => l.unit_price === '' || n(l.unit_price) < 0)) return toast.error('Prix unitaire manquant');
    if (currency !== 'XOF' && !(n(rate) > 0)) return toast.error('Taux de change invalide');
    const body = {
      supplier_id: supplierId, company, order_date: orderDate, expected_date: expected || null, currency, exchange_rate: r,
      ...Object.fromEntries(Object.entries(fees).map(([k, v]) => [k, n(v)])), notes,
      lines: lines.map((l) => ({ product_id: l.product_id, label: l.label, supplier_ref: l.supplier_ref, quantity: n(l.quantity), unit_price: n(l.unit_price) })),
      submit,
    };
    setBusy(submit ? 'submit' : 'draft');
    try {
      const saved = await achatsSend<PurchaseOrder>(id ? 'PUT' : 'POST', id ? `/orders/${id}` : '/orders', body);
      toast.success(!submit ? 'Brouillon enregistré'
        : saved.status === 'A_VALIDER' ? 'Bon envoyé au patron pour validation' : 'Bon validé : vous pouvez le remettre au fournisseur');
      nav(`/admin/achats/${saved.id}`);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };

  if (!loaded || !suppliers) return <Skeleton className="h-96 rounded-xl" />;
  const active = suppliers.filter((s) => s.status === 'ACTIF' || s.id === supplierId);
  const sym = CURRENCY_SYMBOL[currency];

  return (
    <div>
      <PageHeader
        back={{ to: '/admin/achats', label: 'Achats' }}
        icon={<ClipboardList className="h-6 w-6" />}
        title={id ? `Modifier ${po?.number}` : 'Nouveau bon de commande'}
        subtitle={po ? `${po.number} · brouillon créé par ${po.created_by_name || '—'}` : 'Le numéro est attribué à l\'enregistrement'}
        badges={<StatusPill map={PO_STATUS} value="BROUILLON" />}
      />

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <Card title="Fournisseur et livraison">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Fournisseur *">
                <Select value={supplierId} onValueChange={setSupplierId}>
                  <SelectTrigger><SelectValue placeholder="Choisir un fournisseur" /></SelectTrigger>
                  <SelectContent>{active.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} · {s.country}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Société">
                <Segmented<'realtech' | 'albouraq'> value={company} onChange={setCompany} options={[{ value: 'realtech', label: 'RealTech Print' }, { value: 'albouraq', label: 'Al Bouraq' }]} />
              </Field>
            </div>
            {supplier && (
              <div className="mt-4">
                <Notice icon={<Info className="h-4 w-4" />} title={`Conditions : ${termsText(supplier).toLowerCase()}${supplier.lead_days != null ? ` · délai habituel ${supplier.lead_days} jours` : ''}`}>
                  <StatusPill map={KIND} value={supplier.kind} /> Les derniers prix d'achat chez ce fournisseur se remplissent seuls et restent modifiables.
                </Notice>
              </div>
            )}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Date du bon"><Input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} /></Field>
              <Field label="Livraison prévue"><Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} /></Field>
            </div>
          </Card>

          <Card title="Lignes" right={
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setPicker(true)}><Plus className="mr-1 h-4 w-4" />Ajouter un produit</Button>
              <Button variant="outline" onClick={() => setLines([...lines, { key: key(), product_id: null, label: '', supplier_ref: '', quantity: '1', unit_price: '' }])}>
                <Plus className="mr-1 h-4 w-4" />Article hors catalogue
              </Button>
            </div>
          }>
            {lines.length === 0 ? (
              <p className="rounded-lg border border-dashed p-8 text-center text-sm text-gray-500">Ajoutez les produits à commander. Un article hors catalogue n'entrera pas dans le stock.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs text-gray-500">
                    <tr>
                      <th className="p-3 font-medium">Article</th><th className="p-3 font-medium text-right">Quantité</th>
                      <th className="p-3 font-medium text-right">Prix unitaire ({sym})</th><th className="p-3 font-medium text-right">Montant</th>
                      {currency !== 'XOF' && <th className="p-3 font-medium text-right">En F CFA</th>}<th />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.key} className="border-t align-top">
                        <td className="p-3">
                          {l.product_id ? <p className="font-medium text-gray-900">{l.label}</p>
                            : <Input value={l.label} onChange={(e) => setLine(l.key, { label: e.target.value })} placeholder="Désignation" className="h-9" />}
                          <div className="mt-1 flex items-center gap-2">
                            <Input value={l.supplier_ref} onChange={(e) => setLine(l.key, { supplier_ref: e.target.value })} placeholder="Réf. fournisseur" className="h-7 max-w-[160px] text-xs" />
                            {!l.product_id && <Pill tone="amber">Hors catalogue</Pill>}
                          </div>
                        </td>
                        <td className="p-3"><Input type="number" min={1} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} className="ml-auto h-9 w-20 text-right" /></td>
                        <td className="p-3"><Input type="number" min={0} step="any" value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} className="ml-auto h-9 w-28 text-right" /></td>
                        <td className="p-3 text-right font-semibold tabular-nums whitespace-nowrap">{inCurrency(n(l.quantity) * n(l.unit_price), currency)}</td>
                        {currency !== 'XOF' && <td className="p-3 text-right tabular-nums text-gray-500 whitespace-nowrap">{num(n(l.quantity) * n(l.unit_price) * r)}</td>}
                        <td className="p-3 text-right"><Button size="icon" variant="ghost" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><X className="h-4 w-4" /></Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Frais d'approche, devise et notes">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Devise de la commande">
                <Select value={currency} onValueChange={(v) => { setCurrency(v as Currency); if (v === 'XOF') setRate('1'); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{(Object.keys(CURRENCY_LABEL) as Currency[]).map((c) => <SelectItem key={c} value={c}>{CURRENCY_LABEL[c]}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              {currency !== 'XOF' && (
                <Field label={`Taux de change saisi (1 ${sym} = … F CFA)`} hint="Taux connu à la commande, ajustable à la réception si le taux réel diffère.">
                  <Input type="number" min={0} step="any" value={rate} onChange={(e) => setRate(e.target.value)} />
                </Field>
              )}
              <Field label="Transport (F CFA)"><Input type="number" min={0} value={fees.fees_transport} onChange={(e) => setFees({ ...fees, fees_transport: e.target.value })} placeholder="0" /></Field>
              <Field label="Douane (F CFA)"><Input type="number" min={0} value={fees.fees_customs} onChange={(e) => setFees({ ...fees, fees_customs: e.target.value })} placeholder="0" /></Field>
              <Field label="Transitaire (F CFA)"><Input type="number" min={0} value={fees.fees_forwarder} onChange={(e) => setFees({ ...fees, fees_forwarder: e.target.value })} placeholder="0" /></Field>
              <Field label="Autres frais (F CFA)"><Input type="number" min={0} value={fees.fees_other} onChange={(e) => setFees({ ...fees, fees_other: e.target.value })} placeholder="0" /></Field>
            </div>
            <p className="mt-2 text-xs text-gray-500">Les frais sont répartis sur les lignes au prorata de leur montant.</p>
            <Field label="Notes pour le fournisseur" className="mt-4"><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </Card>
        </div>

        <div className="xl:sticky xl:top-20 h-fit">
          <Card title="Résumé">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-gray-500">Sous-total</dt><dd className="tabular-nums">{inCurrency(totals.subtotal, currency)}</dd></div>
              {currency !== 'XOF' && <div className="flex justify-between"><dt className="text-gray-500">Contre-valeur</dt><dd className="tabular-nums">{fcfa(totals.subXof)}</dd></div>}
              <div className="flex justify-between"><dt className="text-gray-500">Frais d'approche</dt><dd className="tabular-nums">{fcfa(totals.feeTotal)}</dd></div>
              <div className="flex items-baseline justify-between border-t pt-3"><dt className="font-semibold">Total</dt><dd className="text-2xl font-bold tabular-nums">{fcfa(totals.total)}</dd></div>
            </dl>
            {totals.costs.length > 0 && (
              <div className="mt-4">
                <p className="mb-1 text-xs font-semibold text-gray-700">Coût de revient unitaire, frais compris</p>
                {totals.costs.map((c) => (
                  <div key={c.key} className="flex justify-between gap-3 border-t py-1.5 text-sm">
                    <span className="truncate text-gray-600">{c.label || 'Article'}</span><span className="font-semibold tabular-nums">{num(c.cost)}</span>
                  </div>
                ))}
              </div>
            )}
            {needsApproval && (
              <div className="mt-4"><Notice tone="orange" icon={<AlertTriangle className="h-4 w-4" />} title={`Au-dessus du seuil de ${fcfa(threshold)}`}>Le bon part chez le patron pour validation.</Notice></div>
            )}
            <div className="mt-4 space-y-2">
              <Button className="w-full" onClick={() => save(true)} disabled={!!busy}>
                {busy === 'submit' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                {needsApproval ? 'Envoyer en validation' : 'Valider le bon'}
              </Button>
              <Button variant="outline" className="w-full" onClick={() => save(false)} disabled={!!busy}>
                {busy === 'draft' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer en brouillon
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <ProductPicker open={picker} onClose={() => setPicker(false)} catalog={catalog} known={prices.map((p) => p.product_id)} onPick={addProduct} />
    </div>
  );
}
