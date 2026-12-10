import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Check, CheckCheck, ChevronRight, FileDown, FileText, Loader2, Minus, Plus, Search, Send, Trash2, Truck, Wallet, X } from 'lucide-react';
import { ReasonDialog } from '@/components/rh/RhUi';
import { PhotoField, ProductPicker } from '@/components/achats/Pickers';
import { cn } from '@/lib/utils';
import { dateFr, errMsg, fcfa, num, todayIso } from '@/lib/immo';
import {
  achatsGet, achatsSend, inCurrency, loadCatalog, openPoPdf, pct, PAY_LABEL, REFUSE_REASONS, termsText, useIsAdmin,
  type CatalogProduct, type PurchaseOrder, type Supplier, type SupplierProduct,
} from '@/lib/achats';
import { REORDER_DRAFT_KEY, type ReorderDraft } from '@/pages/admin/achats/BonForm';
import { Card, Muted, usePatron } from './PatronLayout';
import { ContactButtons, Initials, PaySheet, PoPill, TopBar } from './PatronAchats';

const Spinner = () => <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
type Price = Pick<SupplierProduct, 'product_id' | 'supplier_ref' | 'last_price' | 'last_currency' | 'last_date'>;

/** Barre d'actions collée au-dessus des onglets. */
function ActionBar({ children }: { children: React.ReactNode }) {
  return <div className="sticky bottom-[calc(57px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-2 flex gap-2 border-t border-[#E4E7EC] bg-white px-4 py-3">{children}</div>;
}
const btn = 'flex h-12 flex-1 items-center justify-center gap-2 rounded-xl font-semibold disabled:opacity-60';

// ─── M4 · Bon de commande ───────────────────────────────────────────────────
export function PatronBon() {
  const { id } = useParams();
  const nav = useNavigate();
  const admin = useIsAdmin();
  const { refreshPending } = usePatron();
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [prices, setPrices] = useState<Price[]>([]);
  const [busy, setBusy] = useState(false);
  const [refuse, setRefuse] = useState(false);
  const [pay, setPay] = useState(false);

  const load = useCallback(() => {
    achatsGet<PurchaseOrder>(`/orders/${id}`).then((p) => {
      setPo(p);
      achatsGet<Price[]>(`/suppliers/${p.supplier_id}/prices`).then(setPrices).catch(() => {});
    }).catch((e) => toast.error(errMsg(e)));
  }, [id]);
  useEffect(load, [load]);
  if (!po) return <Spinner />;

  const act = async (path: string, ok: string) => {
    setBusy(true);
    try { setPo(await achatsSend<PurchaseOrder>('POST', `/orders/${po.id}/${path}`, {})); toast.success(ok); refreshPending(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const qtyTotal = po.lines.reduce((t, l) => t + l.quantity, 0);
  const qtyRec = po.lines.reduce((t, l) => t + l.qty_received, 0);
  const fees = ['fees_transport', 'fees_customs', 'fees_forwarder', 'fees_other'].reduce((t, k) => t + Number(po[k as keyof PurchaseOrder] || 0), 0);
  const open = ['ENVOYE', 'PARTIEL'].includes(po.status);
  const canPay = ['ENVOYE', 'PARTIEL', 'RECU'].includes(po.status) && po.remaining > 0.5;

  return (
    <div className="flex flex-col gap-3">
      <TopBar title={po.number} subtitle={`${po.company === 'albouraq' ? 'Al Bouraq' : 'RealTech Print'} · ${dateFr(po.order_date)}`} right={<span className="pr-2"><PoPill status={po.status} /></span>} />

      {po.status === 'A_VALIDER' && (
        <div className="flex gap-2 rounded-xl bg-[#FEF0C7] p-3 text-sm text-[#B54708]">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>Préparé par <b>{po.created_by_name || '—'}</b>. Au-dessus de {fcfa(po.approval_threshold)}, votre accord est nécessaire avant l'envoi au fournisseur.</span>
        </div>
      )}
      {po.rejected_reason && po.status === 'BROUILLON' && (
        <div className="rounded-xl bg-[#FEE4E2] p-3 text-sm text-[#B42318]">Refusé : {po.rejected_reason}</div>
      )}

      <Card className="gap-3">
        <Link to={`/patron/achats/fournisseur/${po.supplier_id}`} className="flex items-center gap-3 text-[#101828] no-underline">
          <Initials name={po.supplier_name} />
          <div className="min-w-0 flex-1"><p className="m-0 font-semibold">{po.supplier_name}</p><Muted>{termsText(po)}{po.supplier_phone ? ` · ${po.supplier_phone}` : ''}</Muted></div>
          <ChevronRight className="h-4 w-4 text-[#98A2B3]" />
        </Link>
        <div className="flex items-end justify-between border-t border-[#F2F4F7] pt-3">
          <div><Muted>Total</Muted><p className="m-0 text-2xl font-bold tabular-nums">{fcfa(po.total_xof)}</p>
            {po.currency !== 'XOF' && <Muted>{inCurrency(po.subtotal, po.currency)} × {num(po.exchange_rate)}{fees > 0 ? ` + frais ${fcfa(fees)}` : ''}</Muted>}</div>
          <div className="text-right"><Muted>Livraison prévue</Muted><p className="m-0 font-semibold">{po.expected_date ? dateFr(po.expected_date) : '—'}</p></div>
        </div>
        {!['BROUILLON', 'A_VALIDER', 'ANNULE'].includes(po.status) && (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-sm"><span>Reçu {qtyRec} / {qtyTotal}</span><span>Payé {fcfa(po.amount_paid)}</span></div>
            <div className="h-1.5 overflow-hidden rounded-full bg-[#E4E7EC]"><div className="h-full rounded-full bg-[#6D28D9]" style={{ width: `${pct(qtyRec, qtyTotal)}%` }} /></div>
            {po.due > 0.5 && <span className="text-sm font-semibold text-[#B42318]">Reste dû sur le reçu : {fcfa(po.due)}{po.due_date ? ` · échéance ${dateFr(po.due_date, { day: 'numeric', month: 'short' })}` : ''}</span>}
          </div>
        )}
      </Card>

      <Card className="gap-0 p-0">
        <div className="flex items-center justify-between p-4 pb-2"><h2 className="m-0 text-base font-semibold">{po.lines.length} article(s)</h2><Muted>vs dernier prix</Muted></div>
        {po.lines.map((l) => {
          const last = prices.find((p) => p.product_id === l.product_id);
          const lp = last?.last_price != null && last.last_currency === po.currency ? Number(last.last_price) : null;
          const diff = lp && po.status === 'A_VALIDER' ? Math.round(((Number(l.unit_price) - lp) / lp) * 100) : null;
          return (
            <div key={l.id} className="flex flex-col gap-1 border-t border-[#F2F4F7] px-4 py-3">
              <div className="flex justify-between gap-2"><span className="min-w-0 flex-1 font-medium">{l.label}</span><b className="tabular-nums">{num(l.quantity * Number(l.unit_price))}</b></div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6472]">
                <span>{l.quantity} × {inCurrency(l.unit_price, po.currency)}{l.product_stock != null ? ` · stock ${l.product_stock}` : ''}</span>
                {diff != null && diff !== 0 && (
                  <span className={cn('font-semibold', diff > 0 ? 'text-[#B42318]' : 'text-[#15803D]')}>{diff > 0 ? '▲' : '▼'} {Math.abs(diff)} % (avant {inCurrency(lp, po.currency)})</span>
                )}
                {diff === 0 && <span className="text-[#15803D]">même prix</span>}
                {l.qty_received + l.qty_refused > 0 && <span>reçu {l.qty_received}{l.qty_refused ? ` · refusé ${l.qty_refused}` : ''}</span>}
              </div>
            </div>
          );
        })}
      </Card>

      {po.notes && <Card><Muted>Note</Muted><p className="m-0 text-sm">{po.notes}</p></Card>}

      {(po.receptions.length > 0 || po.payments.length > 0) && (
        <Card className="gap-0 p-0">
          <h2 className="m-0 p-4 pb-2 text-base font-semibold">Historique</h2>
          {po.receptions.map((r) => (
            <div key={r.id} className="flex items-center gap-3 border-t border-[#F2F4F7] px-4 py-3 text-sm">
              <Truck className="h-4 w-4 text-[#6D28D9]" />
              <span className="flex-1">Réception · {r.lines.reduce((t, l) => t + l.qty_received, 0)} article(s){r.received_by_name ? ` · ${r.received_by_name}` : ''}</span>
              <Muted>{dateFr(r.received_on, { day: 'numeric', month: 'short' })}</Muted>
            </div>
          ))}
          {po.payments.filter((p) => p.status === 'ACTIF').map((p) => (
            <div key={p.id} className="flex items-center gap-3 border-t border-[#F2F4F7] px-4 py-3 text-sm">
              <Wallet className="h-4 w-4 text-[#15803D]" />
              <span className="flex-1">Paiement {PAY_LABEL[p.method]} · <b>{fcfa(p.amount)}</b></span>
              <Muted>{dateFr(p.paid_on, { day: 'numeric', month: 'short' })}</Muted>
            </div>
          ))}
        </Card>
      )}

      {po.supplier_invoice_url && (
        <a href={po.supplier_invoice_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm font-semibold text-[#0B57D0] no-underline">
          <FileText className="h-4 w-4" />Facture du fournisseur {po.supplier_invoice_ref || ''}
        </a>
      )}
      <button onClick={() => openPoPdf(po.id, po.number).catch((e) => toast.error(errMsg(e)))}
        className="flex h-11 items-center justify-center gap-2 rounded-xl border border-[#E4E7EC] bg-white text-sm font-semibold text-[#344054]">
        <FileDown className="h-4 w-4" />{['ENVOYE', 'PARTIEL'].includes(po.status) ? 'PDF du bon · envoyer au fournisseur' : 'PDF du bon'}
      </button>
      {open && <ContactButtons phone={po.supplier_phone} />}

      {po.status === 'A_VALIDER' && admin && (
        <ActionBar>
          <button disabled={busy} onClick={() => setRefuse(true)} className={cn(btn, 'border border-[#B42318] text-[#B42318]')}><X className="h-5 w-5" />Refuser</button>
          <button disabled={busy} onClick={() => act('validate', 'Bon validé et envoyé au fournisseur')} className={cn(btn, 'bg-[#15803D] text-white')}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}Valider
          </button>
        </ActionBar>
      )}
      {po.status === 'BROUILLON' && (
        <ActionBar>
          <button disabled={busy} onClick={() => act('submit', 'Bon envoyé')} className={cn(btn, 'bg-[#0B57D0] text-white')}><Send className="h-5 w-5" />Envoyer le bon</button>
        </ActionBar>
      )}
      {(open || canPay) && (
        <ActionBar>
          {canPay && <button onClick={() => setPay(true)} className={cn(btn, open ? 'border border-[#0B57D0] text-[#0B57D0]' : 'bg-[#0B57D0] text-white')}><Wallet className="h-5 w-5" />Payer</button>}
          {open && <button onClick={() => nav(`/patron/achats/bon/${po.id}/reception`)} className={cn(btn, 'bg-[#0B57D0] text-white')}><Truck className="h-5 w-5" />Réceptionner</button>}
        </ActionBar>
      )}

      <ReasonDialog open={refuse} onOpenChange={setRefuse} tone="destructive" label="Motif du refus"
        title={`Refuser ${po.number}`} description="Le bon revient en brouillon chez la personne qui l'a préparé, avec votre motif." confirm="Confirmer le refus"
        onConfirm={async (reason) => { setPo(await achatsSend<PurchaseOrder>('POST', `/orders/${po.id}/reject`, { reason })); toast.success('Bon refusé'); refreshPending(); }} />
      <PaySheet open={pay} onClose={() => setPay(false)} supplierName={po.supplier_name}
        targets={[{ id: po.id, number: po.number, max: po.remaining }]} onDone={() => { setPay(false); load(); }} />
    </div>
  );
}

// ─── M7 · Réception rapide ──────────────────────────────────────────────────
type RecLine = { received: number; refused: number; reason: string };

export function PatronReception() {
  const { id } = useParams();
  const nav = useNavigate();
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [state, setState] = useState<Record<string, RecLine>>({});
  const [photo, setPhoto] = useState('');
  const [bl, setBl] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    achatsGet<PurchaseOrder>(`/orders/${id}`).then((p) => {
      setPo(p);
      setState(Object.fromEntries(p.lines.map((l) => [l.id, { received: 0, refused: 0, reason: '' }])));
    }).catch((e) => toast.error(errMsg(e)));
  }, [id]);
  if (!po) return <Spinner />;

  const lines = po.lines.filter((l) => l.quantity - l.qty_received > 0);
  const left = (lid: string) => { const l = po.lines.find((x) => x.id === lid)!; return l.quantity - l.qty_received; };
  const set = (lid: string, patch: Partial<RecLine>) => setState((s) => {
    const cur = { ...s[lid], ...patch };
    const max = left(lid);
    cur.received = Math.max(0, Math.min(cur.received, max));
    cur.refused = Math.max(0, Math.min(cur.refused, max - cur.received));
    return { ...s, [lid]: cur };
  });
  const allIn = () => setState(Object.fromEntries(lines.map((l) => [l.id, { received: l.quantity - l.qty_received, refused: 0, reason: '' }])));
  const total = Object.values(state).reduce((t, l) => t + l.received, 0);
  const refused = Object.values(state).reduce((t, l) => t + l.refused, 0);

  const submit = async () => {
    if (!total && !refused) return toast.error('Indiquez au moins une quantité reçue');
    const missing = lines.find((l) => state[l.id].refused > 0 && !state[l.id].reason);
    if (missing) return toast.error(`${missing.label} : choisissez le motif du refus`);
    setBusy(true);
    try {
      await achatsSend('POST', `/orders/${po.id}/receptions`, {
        received_on: todayIso(), delivery_note_ref: bl, photo_url: photo,
        lines: lines.map((l) => ({ po_line_id: l.id, qty_received: state[l.id].received, qty_refused: state[l.id].refused, refuse_reason: state[l.id].reason || null })),
      });
      toast.success(`${total} article(s) entrés en stock`);
      nav(`/patron/achats/bon/${po.id}`, { replace: true });
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Réception" subtitle={`${po.number} · ${po.supplier_name}`} />
      <button onClick={allIn} className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#15803D] bg-[#F0FDF4] font-semibold text-[#15803D]"><CheckCheck className="h-5 w-5" />Tout est arrivé</button>
      <Muted>Sinon, ajustez article par article. Ce qui est refusé ne rentre pas en stock.</Muted>
      {lines.map((l) => {
        const s = state[l.id];
        const max = l.quantity - l.qty_received;
        return (
          <Card key={l.id} className={cn('gap-2.5', s.received === max && 'border-[#15803D]')}>
            <div className="flex justify-between gap-2"><span className="font-semibold">{l.label}</span><Muted>attendu {max}</Muted></div>
            <div className="flex items-center gap-3">
              <button aria-label="Moins" onClick={() => set(l.id, { received: s.received - 1 })} className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E7EC]"><Minus className="h-5 w-5" /></button>
              <input inputMode="numeric" value={s.received} onChange={(e) => set(l.id, { received: Number(e.target.value.replace(/\D/g, '')) || 0 })}
                className="h-11 w-16 rounded-xl border border-[#E4E7EC] text-center text-lg font-bold outline-none focus:border-[#0B57D0]" />
              <button aria-label="Plus" onClick={() => set(l.id, { received: s.received + 1 })} className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E7EC]"><Plus className="h-5 w-5" /></button>
              <span className="flex-1 text-right text-sm text-[#5B6472]">reçus</span>
            </div>
            {s.refused === 0 && s.received < max && (
              <button onClick={() => set(l.id, { refused: max - s.received })} className="self-start text-sm font-semibold text-[#B42318]">Refuser le reste ({max - s.received})</button>
            )}
            {s.refused > 0 && (
              <div className="flex flex-col gap-2 rounded-lg bg-[#FEF3F2] p-2.5">
                <div className="flex items-center justify-between text-sm"><span className="font-semibold text-[#B42318]">{s.refused} refusé(s)</span>
                  <button onClick={() => set(l.id, { refused: 0, reason: '' })} className="text-xs text-[#5B6472] underline">annuler</button></div>
                <div className="flex flex-wrap gap-1.5">
                  {REFUSE_REASONS.map((r) => (
                    <button key={r} onClick={() => set(l.id, { reason: r })}
                      className={cn('rounded-full border px-3 py-1 text-xs font-semibold', s.reason === r ? 'border-[#B42318] bg-[#B42318] text-white' : 'border-[#FDA29B] bg-white text-[#B42318]')}>{r}</button>
                  ))}
                </div>
              </div>
            )}
          </Card>
        );
      })}
      <Card className="gap-3">
        <PhotoField label="Photo du bon de livraison" url={photo} setUrl={setPhoto} />
        <input value={bl} onChange={(e) => setBl(e.target.value)} placeholder="N° du bon de livraison (facultatif)"
          className="h-11 rounded-xl border border-[#E4E7EC] px-3 text-sm outline-none focus:border-[#0B57D0]" />
      </Card>
      <ActionBar>
        <button disabled={busy || (!total && !refused)} onClick={submit} className={cn(btn, 'bg-[#0B57D0] text-white')}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}Valider · {total} en stock{refused ? ` · ${refused} refusé(s)` : ''}
        </button>
      </ActionBar>
    </div>
  );
}

// ─── M6 · Nouveau bon (3 étapes) ────────────────────────────────────────────
type NewLine = { product_id: string; label: string; quantity: number; unit_price: string; supplier_ref: string | null };

export function PatronBonNew() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const admin = useIsAdmin();
  const [step, setStep] = useState(1);
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [prices, setPrices] = useState<Price[]>([]);
  const [lines, setLines] = useState<NewLine[]>([]);
  const [picker, setPicker] = useState(false);
  const [q, setQ] = useState('');
  const [company, setCompany] = useState<'realtech' | 'albouraq'>('realtech');
  const [expected, setExpected] = useState('');
  const [rate, setRate] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [threshold, setThreshold] = useState(1000000);

  useEffect(() => {
    achatsGet<Supplier[]>('/suppliers').then((s) => setSuppliers(s.filter((x) => x.status === 'ACTIF'))).catch((e) => toast.error(errMsg(e)));
    loadCatalog().then(setCatalog).catch(() => {});
    achatsGet<{ approval_threshold: number }>('/summary').then((s) => setThreshold(s.approval_threshold)).catch(() => {});
    if (params.get('from') === 'reorder') {
      try {
        const d = JSON.parse(sessionStorage.getItem(REORDER_DRAFT_KEY) || 'null') as ReorderDraft | null;
        if (d) {
          sessionStorage.removeItem(REORDER_DRAFT_KEY);
          setSupplierId(d.supplier_id);
          setLines(d.lines.map((l) => ({ product_id: l.product_id, label: l.label, quantity: l.quantity, unit_price: l.unit_price != null ? String(l.unit_price) : '', supplier_ref: l.supplier_ref })));
          setStep(2);
        }
      } catch { /* brouillon illisible : ignoré */ }
    } else if (params.get('supplier')) setSupplierId(params.get('supplier')!);
  }, [params]);

  const supplier = suppliers?.find((s) => s.id === supplierId) || null;
  useEffect(() => {
    if (!supplierId) return;
    achatsGet<Price[]>(`/suppliers/${supplierId}/prices`).then(setPrices).catch(() => setPrices([]));
  }, [supplierId]);
  useEffect(() => {
    if (supplier && supplier.company !== 'both') setCompany(supplier.company);
    if (supplier?.lead_days != null && !expected) setExpected(new Date(Date.now() + supplier.lead_days * 86400000).toISOString().slice(0, 10));
  }, [supplier]); // eslint-disable-line react-hooks/exhaustive-deps

  const currency = supplier?.currency || 'XOF';
  const subtotal = lines.reduce((t, l) => t + l.quantity * (Number(l.unit_price) || 0), 0);
  const totalXof = Math.round(subtotal * (currency === 'XOF' ? 1 : Number(rate) || 0));
  const needsOk = !admin && totalXof >= threshold;
  const known = useMemo(() => prices.map((p) => p.product_id), [prices]);

  const addProduct = (p: CatalogProduct) => {
    setPicker(false);
    if (lines.some((l) => l.product_id === p.id)) return toast.info('Déjà dans le bon');
    const last = prices.find((x) => x.product_id === p.id);
    const price = last?.last_price != null && last.last_currency === currency ? String(Number(last.last_price))
      : currency === 'XOF' && p.purchase_price != null ? String(Math.round(Number(p.purchase_price))) : '';
    setLines((ls) => [...ls, { product_id: p.id, label: p.name, quantity: 1, unit_price: price, supplier_ref: last?.supplier_ref || null }]);
  };
  const setLine = (i: number, patch: Partial<NewLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const save = async (submit: boolean) => {
    if (currency !== 'XOF' && !(Number(rate) > 0)) return toast.error('Indiquez le taux de change');
    setBusy(true);
    try {
      const po = await achatsSend<PurchaseOrder>('POST', '/orders', {
        supplier_id: supplierId, company, expected_date: expected || null, currency, exchange_rate: currency === 'XOF' ? 1 : Number(rate), notes, submit,
        lines: lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity, unit_price: Number(l.unit_price) || 0, supplier_ref: l.supplier_ref })),
      });
      toast.success(!submit ? 'Brouillon enregistré' : po.status === 'A_VALIDER' ? 'Bon envoyé au patron pour validation' : 'Bon envoyé');
      nav(`/patron/achats/bon/${po.id}`, { replace: true });
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const steps = ['Fournisseur', 'Articles', 'Résumé'];
  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Nouveau bon de commande" subtitle={`Étape ${step} sur 3 · ${steps[step - 1]}`}
        right={step > 1 ? <button onClick={() => setStep(step - 1)} className="px-3 text-sm font-semibold text-[#0B57D0]">Précédent</button> : undefined} />
      <div className="flex gap-1.5">{steps.map((s, i) => <div key={s} className={cn('h-1 flex-1 rounded-full', i < step ? 'bg-[#0B57D0]' : 'bg-[#E4E7EC]')} />)}</div>

      {step === 1 && (
        <>
          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-[#98A2B3]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un fournisseur"
              className="h-11 w-full rounded-xl border border-[#E4E7EC] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#0B57D0]" />
          </div>
          {!suppliers ? <Spinner /> : suppliers.filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase())).map((s) => (
            <button key={s.id} onClick={() => { if (s.id !== supplierId) { setLines([]); setExpected(''); } setSupplierId(s.id); setStep(2); }}
              className={cn('flex items-center gap-3 rounded-xl border bg-white p-3 text-left', s.id === supplierId ? 'border-2 border-[#0B57D0]' : 'border-[#E4E7EC]')}>
              <Initials name={s.name} />
              <div className="min-w-0 flex-1"><p className="m-0 font-semibold">{s.name}</p><Muted>{termsText(s)}{s.lead_days != null ? ` · livre en ${s.lead_days} j` : ''}</Muted></div>
              <ChevronRight className="h-4 w-4 text-[#98A2B3]" />
            </button>
          ))}
          <Muted>Nouveau fournisseur ? Créez-le d'abord depuis l'ordinateur (Achats › Fournisseurs).</Muted>
        </>
      )}

      {step === 2 && supplier && (
        <>
          <Card className="flex-row items-center gap-3 py-3"><Initials name={supplier.name} className="h-9 w-9" /><span className="flex-1 font-semibold">{supplier.name}</span>
            <button onClick={() => setStep(1)} className="text-sm font-semibold text-[#0B57D0]">Changer</button></Card>
          {lines.map((l, i) => {
            const last = prices.find((p) => p.product_id === l.product_id);
            return (
              <Card key={l.product_id} className="gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold">{l.label}</span>
                  <button aria-label="Retirer" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="p-1 text-[#98A2B3]"><Trash2 className="h-4 w-4" /></button>
                </div>
                <div className="flex items-center gap-2">
                  <button aria-label="Moins" onClick={() => setLine(i, { quantity: Math.max(1, l.quantity - 1) })} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E4E7EC]"><Minus className="h-4 w-4" /></button>
                  <input inputMode="numeric" value={l.quantity} onChange={(e) => setLine(i, { quantity: Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1) })}
                    className="h-10 w-14 rounded-xl border border-[#E4E7EC] text-center font-bold outline-none" />
                  <button aria-label="Plus" onClick={() => setLine(i, { quantity: l.quantity + 1 })} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E4E7EC]"><Plus className="h-4 w-4" /></button>
                  <span className="text-[#98A2B3]">×</span>
                  <input inputMode="decimal" value={l.unit_price} placeholder="Prix" onChange={(e) => setLine(i, { unit_price: e.target.value.replace(/[^\d.]/g, '') })}
                    className="h-10 min-w-0 flex-1 rounded-xl border border-[#E4E7EC] px-3 text-right font-semibold outline-none focus:border-[#0B57D0]" />
                </div>
                <Muted>{last?.last_price != null ? `Dernier prix ${inCurrency(last.last_price, last.last_currency || 'XOF')}${last.last_date ? ` (${dateFr(last.last_date, { day: 'numeric', month: 'short' })})` : ''}` : 'Jamais acheté chez ce fournisseur'}
                  {' · '}<b>{inCurrency(l.quantity * (Number(l.unit_price) || 0), currency)}</b></Muted>
              </Card>
            );
          })}
          <button onClick={() => setPicker(true)} className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#0B57D0] font-semibold text-[#0B57D0]"><Plus className="h-5 w-5" />Ajouter un article</button>
          <ActionBar>
            <div className="flex flex-1 flex-col justify-center"><Muted>Sous-total</Muted><b className="tabular-nums">{inCurrency(subtotal, currency)}</b></div>
            <button disabled={!lines.length || lines.some((l) => l.unit_price === '')} onClick={() => setStep(3)} className={cn(btn, 'bg-[#0B57D0] text-white')}>Continuer</button>
          </ActionBar>
          <ProductPicker open={picker} onClose={() => setPicker(false)} catalog={catalog} known={known} onPick={addProduct} />
        </>
      )}

      {step === 3 && supplier && (
        <>
          <Card className="gap-3">
            <div className="flex items-center gap-3"><Initials name={supplier.name} className="h-9 w-9" /><div><p className="m-0 font-semibold">{supplier.name}</p><Muted>{termsText(supplier)}</Muted></div></div>
            {lines.map((l) => (
              <div key={l.product_id} className="flex justify-between gap-2 border-t border-[#F2F4F7] pt-2 text-sm"><span>{l.quantity} × {l.label}</span><b className="tabular-nums">{inCurrency(l.quantity * Number(l.unit_price), currency)}</b></div>
            ))}
            <div className="flex items-end justify-between border-t border-[#E4E7EC] pt-3"><span className="font-semibold">Total</span><span className="text-2xl font-bold tabular-nums">{fcfa(totalXof)}</span></div>
          </Card>
          <Card className="gap-3">
            {currency !== 'XOF' && (
              <label className="flex flex-col gap-1 text-sm font-semibold text-[#344054]">Taux de change (1 {currency} en F CFA)
                <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))} className="h-11 rounded-xl border border-[#E4E7EC] px-3 font-normal outline-none focus:border-[#0B57D0]" />
              </label>
            )}
            {supplier.company === 'both' && (
              <div className="flex flex-col gap-1 text-sm font-semibold text-[#344054]">Pour
                <div className="grid grid-cols-2 gap-2">
                  {(['realtech', 'albouraq'] as const).map((c) => (
                    <button key={c} onClick={() => setCompany(c)} className={cn('h-11 rounded-xl border font-semibold', company === c ? 'border-2 border-[#0B57D0] bg-[#F5F9FF] text-[#0B57D0]' : 'border-[#E4E7EC]')}>{c === 'realtech' ? 'RealTech Print' : 'Al Bouraq'}</button>
                  ))}
                </div>
              </div>
            )}
            <label className="flex flex-col gap-1 text-sm font-semibold text-[#344054]">Livraison prévue le
              <input type="date" value={expected} min={todayIso()} onChange={(e) => setExpected(e.target.value)} className="h-11 rounded-xl border border-[#E4E7EC] px-3 font-normal outline-none focus:border-[#0B57D0]" />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-[#344054]">Note pour le fournisseur
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="rounded-xl border border-[#E4E7EC] p-3 font-normal outline-none focus:border-[#0B57D0]" />
            </label>
          </Card>
          {needsOk && <div className="rounded-xl bg-[#FEF0C7] p-3 text-sm text-[#B54708]">Au-dessus de {fcfa(threshold)} : le bon partira chez le patron pour validation.</div>}
          <ActionBar>
            <button disabled={busy} onClick={() => save(false)} className={cn(btn, 'border border-[#E4E7EC] text-[#344054]')}>Brouillon</button>
            <button disabled={busy} onClick={() => save(true)} className={cn(btn, 'flex-[2] bg-[#0B57D0] text-white')}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}{needsOk ? 'Envoyer pour validation' : 'Envoyer le bon'}
            </button>
          </ActionBar>
        </>
      )}
    </div>
  );
}
