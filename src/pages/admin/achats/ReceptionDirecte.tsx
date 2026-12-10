import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Banknote, Building2, Check, Info, Loader2, Pencil, Plus, Smartphone, Truck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Pill } from '@/components/immo/ImmoUi';
import { Card, Field, Notice, PageHeader, Segmented } from '@/components/achats/AchatsUi';
import { PhotoField, ProductPicker } from '@/components/achats/Pickers';
import { dateFr, errMsg, fcfa, num, todayIso } from '@/lib/immo';
import {
  achatsGet, achatsSend, CURRENCY_LABEL, CURRENCY_SYMBOL, inCurrency, loadCatalog, PAY_METHODS, termsText,
  type CatalogProduct, type Currency, type PoListItem, type PurchaseOrder, type Supplier, type SupplierPayMethod, type SupplierProduct,
} from '@/lib/achats';
import { cn } from '@/lib/utils';
import { SupplierSheet, emptySupplier, type SupplierForm } from './Fournisseurs';

type Line = { key: string; product_id: string | null; label: string; supplier_ref: string; quantity: string; unit_price: string; stock?: number };
const key = () => Math.random().toString(36).slice(2);
const n = (v: string | number | null | undefined) => Number(v) || 0;
const METHOD_ICON: Record<SupplierPayMethod, JSX.Element> = {
  cash: <Banknote className="h-4 w-4 text-emerald-600" />, wave: <Smartphone className="h-4 w-4 text-sky-600" />,
  orange_money: <Smartphone className="h-4 w-4 text-orange-600" />, transfer: <Building2 className="h-4 w-4 text-blue-600" />,
  cheque: <Pencil className="h-4 w-4 text-violet-600" />,
};

// Réception sans bon préalable : la marchandise est là, on l'enregistre avec son origine.
// Crée un bon « réception directe » déjà reçu, puis, si demandé, le paiement.
export default function ReceptionDirecte() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [prices, setPrices] = useState<Pick<SupplierProduct, 'product_id' | 'supplier_ref' | 'last_price' | 'last_currency'>[]>([]);
  const [openOrders, setOpenOrders] = useState<PoListItem[]>([]);
  const [supplierForm, setSupplierForm] = useState<SupplierForm | null>(null);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  const [supplierId, setSupplierId] = useState(params.get('supplier') || '');
  const [source, setSource] = useState<'RECEPTION_DIRECTE' | 'CONFRERE'>('RECEPTION_DIRECTE');
  const [company, setCompany] = useState<'realtech' | 'albouraq'>('realtech');
  const [date, setDate] = useState(todayIso());
  const [currency, setCurrency] = useState<Currency>('XOF');
  const [rate, setRate] = useState('1');
  const [fees, setFees] = useState('');
  const [noteRef, setNoteRef] = useState('');
  const [photo, setPhoto] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [payNow, setPayNow] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<SupplierPayMethod>('cash');
  const [payRef, setPayRef] = useState('');

  const loadSuppliers = () => achatsGet<Supplier[]>('/suppliers').then(setSuppliers).catch((e) => toast.error(errMsg(e)));
  useEffect(() => { loadSuppliers(); loadCatalog().then(setCatalog).catch(() => {}); }, []);

  const supplier = suppliers?.find((s) => s.id === supplierId) || null;
  useEffect(() => {
    if (!supplier) { setOpenOrders([]); return; }
    setCurrency(supplier.currency);
    if (supplier.currency === 'XOF') setRate('1');
    if (supplier.company !== 'both') setCompany(supplier.company);
    setSource(supplier.kind === 'CONFRERE' ? 'CONFRERE' : 'RECEPTION_DIRECTE');
    setPayNow(supplier.payment_terms === 'COMPTANT');
    achatsGet<typeof prices>(`/suppliers/${supplier.id}/prices`).then(setPrices).catch(() => setPrices([]));
    achatsGet<PoListItem[]>(`/orders?supplier_id=${supplier.id}&status=ENVOYE,PARTIEL`).then(setOpenOrders).catch(() => setOpenOrders([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplier?.id]);

  const r = currency === 'XOF' ? 1 : n(rate);
  const subtotal = lines.reduce((s, l) => s + n(l.quantity) * n(l.unit_price), 0);
  const total = subtotal * r + n(fees);
  useEffect(() => { if (payNow) setPayAmount(String(Math.round(total))); }, [payNow, total]);
  const stockLines = lines.filter((l) => l.product_id && n(l.quantity) > 0);

  const addProduct = (p: CatalogProduct) => {
    if (lines.some((l) => l.product_id === p.id)) { toast.info(`${p.name} est déjà dans la liste`); return; }
    const known = prices.find((x) => x.product_id === p.id);
    setLines((ls) => [...ls, {
      key: key(), product_id: p.id, label: p.name, supplier_ref: known?.supplier_ref || '', quantity: '1', stock: p.stock,
      unit_price: known?.last_price != null && (known.last_currency || currency) === currency ? String(Number(known.last_price))
        : currency === 'XOF' && Number(p.purchase_price) > 0 ? String(Number(p.purchase_price)) : '',
    }]);
  };
  const setLine = (k: string, patch: Partial<Line>) => setLines(lines.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  const submit = async () => {
    if (!supplierId) return toast.error('Choisissez le fournisseur : chaque entrée de stock doit avoir une origine');
    if (!lines.length) return toast.error('Ajoutez les articles reçus');
    if (lines.some((l) => !l.label.trim())) return toast.error("Nom de l'article manquant");
    if (lines.some((l) => n(l.quantity) <= 0)) return toast.error('Quantité invalide');
    if (lines.some((l) => l.unit_price === '' || n(l.unit_price) < 0)) return toast.error("Prix d'achat manquant : il sert au coût de revient et à la marge");
    if (currency !== 'XOF' && !(n(rate) > 0)) return toast.error('Taux de change invalide');
    const pay = payNow ? Math.round(n(payAmount)) : 0;
    if (payNow && (pay <= 0 || pay > Math.round(total))) return toast.error(`Montant payé entre 1 et ${fcfa(total)}`);
    setBusy(true);
    try {
      const res = await achatsSend<PurchaseOrder>('POST', '/receptions/direct', {
        supplier_id: supplierId, source, company, order_date: date, received_on: date, currency, exchange_rate: r,
        fees_other: n(fees), notes, delivery_note_ref: noteRef, photo_url: photo,
        lines: lines.map((l) => ({ product_id: l.product_id, label: l.label, supplier_ref: l.supplier_ref, quantity: n(l.quantity), unit_price: n(l.unit_price) })),
      });
      if (pay > 0) {
        try {
          await achatsSend('POST', `/orders/${res.id}/payments`, { amount: pay, method: payMethod, paid_on: date, reference: payRef });
        } catch (e) {
          toast.error(`Réception enregistrée, mais le paiement a échoué : ${errMsg(e)}. Enregistrez-le depuis le bon.`);
          nav(`/admin/achats/${res.id}`);
          return;
        }
      }
      toast.success(`Réception enregistrée (${res.number})${pay > 0 ? ` et paiement de ${fcfa(pay)}` : ''} : le stock est à jour`);
      nav(`/admin/achats/${res.id}`);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  if (!suppliers) return <Skeleton className="h-96 rounded-xl" />;
  const active = suppliers.filter((s) => s.status === 'ACTIF');
  const sym = CURRENCY_SYMBOL[currency];

  return (
    <div>
      <PageHeader
        back={{ to: '/admin/stock', label: 'Stock' }}
        icon={<Truck className="h-6 w-6" />}
        title="Réception sans bon de commande"
        subtitle="La marchandise est arrivée : enregistrez d'où elle vient. Le stock entre avec son fournisseur, son prix et sa date."
      />

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <Card title="Provenance">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Fournisseur *">
                <div className="flex gap-2">
                  <Select value={supplierId} onValueChange={setSupplierId}>
                    <SelectTrigger><SelectValue placeholder="Choisir un fournisseur" /></SelectTrigger>
                    <SelectContent>{active.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} · {s.city || s.country}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button variant="outline" size="icon" title="Nouveau fournisseur" onClick={() => setSupplierForm({ ...emptySupplier })}><Plus className="h-4 w-4" /></Button>
                </div>
              </Field>
              <Field label="Société">
                <Segmented<'realtech' | 'albouraq'> value={company} onChange={setCompany} options={[{ value: 'realtech', label: 'RealTech Print' }, { value: 'albouraq', label: 'Al Bouraq' }]} />
              </Field>
              <Field label="Nature">
                <Segmented<'RECEPTION_DIRECTE' | 'CONFRERE'> value={source} onChange={setSource}
                  options={[{ value: 'RECEPTION_DIRECTE', label: 'Achat fournisseur' }, { value: 'CONFRERE', label: 'Dépannage confrère' }]} />
              </Field>
              <Field label="Date de réception"><Input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} /></Field>
            </div>
            {supplier && <p className="mt-3 text-sm text-gray-500">Conditions : {termsText(supplier).toLowerCase()}{supplier.currency !== 'XOF' ? ` · prix en ${CURRENCY_LABEL[supplier.currency]}` : ''}</p>}
            {openOrders.length > 0 && (
              <div className="mt-4">
                <Notice tone="orange" icon={<AlertTriangle className="h-4 w-4" />} title={`${supplier?.name} a ${openOrders.length} bon(s) en attente de livraison`}>
                  Si cette marchandise correspond à un bon, réceptionnez-le plutôt, sinon le stock sera compté deux fois :{' '}
                  {openOrders.map((o, i) => (
                    <span key={o.id}>{i > 0 && ', '}<Link to={`/admin/achats/${o.id}`} className="font-semibold underline">{o.number}</Link> ({dateFr(o.order_date)}, {fcfa(o.total_xof)})</span>
                  ))}
                </Notice>
              </div>
            )}
            {source === 'CONFRERE' && (
              <div className="mt-4"><Notice icon={<Info className="h-4 w-4" />} title="Dépannage confrère">
                Le confrère devient votre créancier pour ce montant : le reste à payer apparaît sur le bon et dans le solde dû aux fournisseurs.
              </Notice></div>
            )}
          </Card>

          <Card title="Articles reçus" right={
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setPicker(true)}><Plus className="mr-1 h-4 w-4" />Ajouter un produit</Button>
              <Button variant="outline" onClick={() => setLines([...lines, { key: key(), product_id: null, label: '', supplier_ref: '', quantity: '1', unit_price: '' }])}>
                <Plus className="mr-1 h-4 w-4" />Hors catalogue
              </Button>
            </div>
          }>
            {lines.length === 0 ? (
              <p className="rounded-lg border border-dashed p-8 text-center text-sm text-gray-500">Ajoutez les produits reçus avec la quantité et le prix d'achat unitaire.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs text-gray-500">
                    <tr><th className="p-3 font-medium">Article</th><th className="p-3 text-right font-medium">Stock actuel</th><th className="p-3 text-right font-medium">Quantité reçue</th>
                      <th className="p-3 text-right font-medium">Prix unitaire ({sym})</th><th className="p-3 text-right font-medium">Montant</th><th /></tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.key} className="border-t align-top">
                        <td className="p-3">
                          {l.product_id ? <p className="font-medium text-gray-900">{l.label}</p>
                            : <Input value={l.label} onChange={(e) => setLine(l.key, { label: e.target.value })} placeholder="Désignation" className="h-9" />}
                          {!l.product_id && <Pill tone="amber" className="mt-1">Hors catalogue · n'entre pas en stock</Pill>}
                        </td>
                        <td className="p-3 text-right tabular-nums text-gray-500">
                          {l.product_id ? <>{l.stock ?? '—'}{l.stock != null && n(l.quantity) > 0 && <span className="text-emerald-600"> → {l.stock + Math.floor(n(l.quantity))}</span>}</> : '—'}
                        </td>
                        <td className="p-3"><Input type="number" min={1} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} className="ml-auto h-9 w-20 text-right" /></td>
                        <td className="p-3"><Input type="number" min={0} step="any" value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} className={cn('ml-auto h-9 w-28 text-right', l.unit_price === '' && 'border-orange-400')} /></td>
                        <td className="p-3 text-right font-semibold tabular-nums whitespace-nowrap">{inCurrency(n(l.quantity) * n(l.unit_price), currency)}</td>
                        <td className="p-3 text-right"><Button size="icon" variant="ghost" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><X className="h-4 w-4" /></Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {currency !== 'XOF' && (
                <Field label={`Taux de change (1 ${sym} = … F CFA)`}><Input type="number" min={0} step="any" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
              )}
              <Field label="Frais (transport, manutention…) en F CFA" hint="Répartis sur les articles au prorata de leur montant.">
                <Input type="number" min={0} value={fees} onChange={(e) => setFees(e.target.value)} placeholder="0" />
              </Field>
            </div>
          </Card>

          <Card title="Justificatif">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="N° du bon de livraison ou de la facture"><Input value={noteRef} onChange={(e) => setNoteRef(e.target.value)} placeholder="BL-…" /></Field>
              <PhotoField label="Photo du bon de livraison" url={photo} setUrl={setPhoto} />
            </div>
            <Field label="Notes" className="mt-4"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </Card>
        </div>

        <div className="h-fit xl:sticky xl:top-20">
          <Card title="Résumé">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-gray-500">Articles</dt><dd className="tabular-nums">{inCurrency(subtotal, currency)}</dd></div>
              {currency !== 'XOF' && <div className="flex justify-between"><dt className="text-gray-500">Contre-valeur</dt><dd className="tabular-nums">{fcfa(subtotal * r)}</dd></div>}
              <div className="flex justify-between"><dt className="text-gray-500">Frais</dt><dd className="tabular-nums">{fcfa(fees)}</dd></div>
              <div className="flex items-baseline justify-between border-t pt-3"><dt className="font-semibold">Total</dt><dd className="text-2xl font-bold tabular-nums">{fcfa(total)}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-gray-500">{num(stockLines.reduce((s, l) => s + Math.floor(n(l.quantity)), 0))} article(s) entrent en stock sur {stockLines.length} produit(s).</p>

            <div className="mt-4 rounded-lg border p-3">
              <label className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-gray-900">Payé maintenant</span>
                <Switch checked={payNow} onCheckedChange={setPayNow} />
              </label>
              {payNow ? (
                <div className="mt-3 space-y-3">
                  <Field label="Montant payé (F CFA)"><Input type="number" min={1} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></Field>
                  <div className="grid grid-cols-2 gap-2">
                    {PAY_METHODS.map((m) => (
                      <button key={m.value} type="button" onClick={() => setPayMethod(m.value)}
                        className={cn('flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm', payMethod === m.value ? 'border-blue-600 ring-2 ring-blue-100' : 'hover:bg-gray-50')}>
                        {METHOD_ICON[m.value]}{m.label}
                      </button>
                    ))}
                  </div>
                  <Field label="Référence"><Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="N° de transaction…" /></Field>
                  <p className="text-xs text-gray-500">Crée la dépense « Achats de marchandises ».{n(payAmount) < Math.round(total) && total > 0 ? ` Reste dû : ${fcfa(total - n(payAmount))}.` : ''}</p>
                </div>
              ) : (
                <p className="mt-2 text-xs text-gray-500">{total > 0 ? `${fcfa(total)} seront dus à ${supplier?.name || 'ce fournisseur'}. Vous paierez depuis le bon.` : 'Rien à payer pour l\'instant.'}</p>
              )}
            </div>

            <Button className="mt-4 w-full" onClick={submit} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Enregistrer la réception
            </Button>
          </Card>
        </div>
      </div>

      <ProductPicker open={picker} onClose={() => setPicker(false)} catalog={catalog} known={prices.map((p) => p.product_id)} onPick={addProduct} />
      <SupplierSheet form={supplierForm} setForm={setSupplierForm} onSaved={(s) => { loadSuppliers(); setSupplierId(s.id); }} />
    </div>
  );
}
