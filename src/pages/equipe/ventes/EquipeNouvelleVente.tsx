// E6 → E9 · Nouvelle vente (client, articles, paiement, vente enregistrée)
// Avec ?proforma=1 : mêmes deux premières étapes, puis création d'une proforma.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Box, Check, CheckCircle2, Eye, Loader2, MessageCircle, Minus, Pencil, Plus, Search, Wrench, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import {
  F, aSend, fmtPhone, orderRef, payName, waLink, wGet,
  type CatalogProduct, type CatalogService, type ClientRow, type PayMethodId,
} from '@/lib/equipe';
import { invoiceForOrder, shareInvoice } from '@/lib/equipeShare';
import type { Invoice } from '@/lib/invoiceTemplate';
import { AmountInput, BottomBar, ClientAvatar, PayMethodGrid, Segmented, Sheet, btnGreen, btnOutline, btnPrimary } from './ui';
import { ClientSheet, Field, inputCls } from './EquipeClient';

type Client = { id: string; full_name: string; phone: string | null } | null; // null = client de passage
interface Line { key: string; product_id?: string; service_id?: string; name: string; unit_price: number; quantity: number; stock?: number }
type Receive = 'none' | 'deposit' | 'all';
interface Done { id: string; total: number; received: number; method: PayMethodId; delivered: boolean; client: Client; items: number }

export default function EquipeNouvelleVente() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const proforma = sp.get('proforma') === '1';
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [client, setClient] = useState<Client | undefined>(undefined); // undefined = pas encore choisi
  const [lines, setLines] = useState<Line[]>([]);
  const [done, setDone] = useState<Done | null>(null);

  // « Nouvelle vente pour ce client » depuis la fiche client
  useEffect(() => {
    const id = sp.get('client');
    if (!id) return;
    wGet<ClientRow>(`/clients/${id}`).then((c) => { setClient({ id: c.id, full_name: c.full_name, phone: c.phone }); setStep(2); }).catch(() => {});
  }, [sp]);

  const close = () => (lines.length && !done && !window.confirm('Abandonner cette vente ?') ? null : nav('/equipe/ventes'));
  const back = () => (step === 1 ? close() : setStep((s) => (s - 1) as 1 | 2));
  const title = proforma ? 'Nouvelle proforma' : 'Nouvelle vente';

  if (done) return <SaleDone d={done} onNew={() => { setDone(null); setLines([]); setClient(undefined); setStep(1); }} />;

  return (
    <div className="pb-28">
      <div className="sticky top-0 z-20 -mx-4 mb-3 border-b border-[#E4E7EC] bg-white px-2 pt-[calc(env(safe-area-inset-top)+10px)]">
        <div className="flex items-center gap-2 pb-2.5">
          <button aria-label="Retour" onClick={back} className="flex h-10 w-10 items-center justify-center"><ArrowLeft className="h-6 w-6" /></button>
          <div className="min-w-0 flex-1">
            <h1 className="m-0 text-lg font-bold leading-tight">{title}</h1>
            <p className="m-0 text-xs text-[#5B6472]">Étape {step} sur 3</p>
          </div>
          <button aria-label="Fermer" onClick={close} className="flex h-10 w-10 items-center justify-center"><X className="h-6 w-6" /></button>
        </div>
        <div className="flex gap-1.5 px-2 pb-2">
          {[1, 2, 3].map((n) => <span key={n} className={cn('h-1 flex-1 rounded-full', n <= step ? 'bg-[#0B57D0]' : 'bg-[#E4E7EC]')} />)}
        </div>
      </div>
      {step === 1 && <StepClient proforma={proforma} value={client} onPick={setClient} onNext={() => setStep(2)} />}
      {step === 2 && <StepItems lines={lines} setLines={setLines} onNext={() => setStep(3)} proforma={proforma} />}
      {step === 3 && client !== undefined && (proforma
        ? <StepProforma client={client} lines={lines} />
        : <StepPay client={client} lines={lines} onDone={setDone} />)}
    </div>
  );
}

// ─── E6 · Client ────────────────────────────────────────────────────────────
function StepClient({ value, onPick, onNext, proforma }: { value: Client | undefined; onPick: (c: Client) => void; onNext: () => void; proforma: boolean }) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<ClientRow[] | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      wGet<ClientRow[]>(`/clients?limit=${text.trim() ? 20 : 6}${text.trim() ? `&q=${encodeURIComponent(text.trim())}` : ''}`).then(setRows).catch((e) => toast.error(errMsg(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [text]);

  const card = (selected: boolean) => cn('flex w-full items-center gap-3 rounded-2xl border bg-white p-4 text-left', selected ? 'border-2 border-[#0B57D0]' : 'border-[#E4E7EC]');
  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center gap-2.5 rounded-2xl border border-[#E4E7EC] bg-white px-3.5 py-3">
        <Search className="h-5 w-5 text-[#5B6472]" />
        <input value={text} onChange={(e) => setText(e.target.value)} type="search" placeholder="Téléphone ou nom du client" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
      </label>
      {!proforma && (
        <button onClick={() => onPick(null)} className={card(value === null)}>
          <ClientAvatar name="Client Passage" className="bg-[#EAF1FE] text-[#0B57D0]" />
          <span className="flex-1"><span className="block text-[17px] font-bold">Client de passage</span><span className="text-[13px] text-[#5B6472]">Sans nom ni numéro</span></span>
          {value === null && <Check className="h-6 w-6 text-[#0B57D0]" />}
        </button>
      )}
      <p className="m-0 mt-1 text-[15px] font-semibold">{text.trim() ? 'Résultats' : 'Récents'}</p>
      {!rows ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-gray-400" /> : rows.length === 0 ? <p className="m-0 text-sm text-[#5B6472]">Aucun client trouvé.</p> : rows.map((c) => {
        const on = !!value && value.id === c.id;
        return (
          <button key={c.id} onClick={() => onPick({ id: c.id, full_name: c.full_name, phone: c.phone })} className={card(on)}>
            <ClientAvatar name={c.full_name} />
            <span className="min-w-0 flex-1"><span className="block truncate text-[17px] font-bold">{c.full_name}</span><span className="text-[13px] text-[#5B6472]">{fmtPhone(c.phone) || 'Sans numéro'}</span></span>
            {on && <CheckCircle2 className="h-6 w-6 text-[#0B57D0]" />}
          </button>
        );
      })}
      <button onClick={() => setAdding(true)} className="flex items-center justify-center gap-2 rounded-2xl border-[1.5px] border-[#0B57D0] bg-white py-3.5 text-[16px] font-semibold text-[#0B57D0]">
        <Plus className="h-5 w-5" />Nouveau client (nom + téléphone)
      </button>
      <ClientSheet open={adding} initialName={/\d{3}/.test(text) ? '' : text.trim()} onClose={() => setAdding(false)}
        onSaved={(c) => { setAdding(false); onPick(c); onNext(); }} />
      <BottomBar>
        <button className={btnPrimary} disabled={value === undefined} onClick={onNext}>
          {value === undefined ? 'Choisissez un client' : `Continuer avec ${value ? value.full_name : 'le client de passage'}`}
        </button>
      </BottomBar>
    </div>
  );
}

// ─── E7 · Articles ──────────────────────────────────────────────────────────
function StepItems({ lines, setLines, onNext, proforma }: { lines: Line[]; setLines: (f: (l: Line[]) => Line[]) => void; onNext: () => void; proforma: boolean }) {
  const [text, setText] = useState('');
  const [cat, setCat] = useState<{ products: CatalogProduct[]; services: CatalogService[] } | null>(null);
  const [free, setFree] = useState(false);
  const [editPrice, setEditPrice] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      wGet<{ products: CatalogProduct[]; services: CatalogService[] }>(`/catalog${text.trim() ? `?q=${encodeURIComponent(text.trim())}` : ''}`).then(setCat).catch((e) => toast.error(errMsg(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [text]);

  const inCart = (key: string) => lines.find((l) => l.key === key)?.quantity || 0;
  const add = (l: Omit<Line, 'quantity'>) => {
    // Une proforma ne réserve rien : le stock n'est vérifié qu'à la transformation en commande
    if (!proforma && l.stock != null && inCart(l.key) >= l.stock) return toast.error(l.stock <= 0 ? `${l.name} : rupture de stock` : `${l.name} : seulement ${l.stock} en stock`);
    setLines((ls) => (ls.some((x) => x.key === l.key) ? ls.map((x) => (x.key === l.key ? { ...x, quantity: x.quantity + 1 } : x)) : [...ls, { ...l, quantity: 1 }]));
  };
  const setQty = (key: string, q: number) => setLines((ls) => ls.flatMap((x) => {
    if (x.key !== key) return [x];
    if (q <= 0) return [];
    if (!proforma && x.stock != null && q > x.stock) { toast.error(`${x.name} : seulement ${x.stock} en stock`); return [x]; }
    return [{ ...x, quantity: q }];
  }));
  const total = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const shown = text.trim() || lines.length === 0 ? cat : cat && { products: cat.products.slice(0, 4), services: cat.services.slice(0, 2) };

  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center gap-2.5 rounded-2xl border border-[#E4E7EC] bg-white px-3.5 py-3">
        <Search className="h-5 w-5 text-[#5B6472]" />
        <input value={text} onChange={(e) => setText(e.target.value)} type="search" placeholder="Produit, service ou référence" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
      </label>
      {!shown ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-gray-400" /> : (
        <>
          {shown.products.map((p) => {
            const out = p.stock <= 0;
            return (
              <button key={p.id} onClick={() => add({ key: `p:${p.id}`, product_id: p.id, name: p.name, unit_price: p.price, stock: p.stock })}
                className={cn('flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3 text-left', out && !proforma && 'opacity-70')}>
                {p.image_url ? <img src={p.image_url} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                  : <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', out ? 'bg-[#FEE4E2] text-[#B42318]' : 'bg-[#FEF0C7] text-[#B54708]')}><Box className="h-6 w-6" /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold leading-snug">{p.name}</span>
                  <span className={cn('text-[13px] font-medium', out ? 'text-[#B42318]' : p.stock <= 5 ? 'text-[#C2410C]' : 'text-[#5B6472]')}>{out ? 'Rupture' : `${p.stock} en stock`}</span>
                </span>
                <span className="shrink-0 text-[16px] font-bold text-[#0B57D0]">{F(p.price)}</span>
                <Plus className="h-5 w-5 shrink-0 text-[#0B57D0]" />
              </button>
            );
          })}
          {shown.services.map((s) => (
            <button key={s.id} onClick={() => add({ key: `s:${s.id}`, service_id: s.id, name: s.name, unit_price: s.price })}
              className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3 text-left">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#EDE9FE] text-[#6D28D9]"><Wrench className="h-6 w-6" /></span>
              <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold leading-snug">{s.name}</span><span className="text-[13px] text-[#5B6472]">Service</span></span>
              <span className="shrink-0 text-[16px] font-bold text-[#0B57D0]">{F(s.price)}</span>
              <Plus className="h-5 w-5 shrink-0 text-[#0B57D0]" />
            </button>
          ))}
          {shown.products.length + shown.services.length === 0 && <p className="m-0 text-center text-sm text-[#5B6472]">Rien dans le catalogue. Ajoutez un article hors catalogue.</p>}
        </>
      )}
      <button onClick={() => setFree(true)} className="flex items-center justify-center gap-2 rounded-2xl border-[1.5px] border-[#0B57D0] bg-white py-3.5 text-[16px] font-semibold text-[#0B57D0]">
        <Plus className="h-5 w-5" />Article hors catalogue
      </button>

      {lines.length > 0 && (
        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-4">
          <div className="flex items-center justify-between border-b border-[#F2F4F7] pb-2">
            <p className="m-0 text-[17px] font-bold">Panier · {count} article{count > 1 ? 's' : ''}</p>
            <button onClick={() => setLines(() => [])} className="text-[15px] font-semibold text-[#0B57D0]">Vider</button>
          </div>
          {lines.map((l) => (
            <div key={l.key} className="flex items-center gap-3 border-b border-[#F2F4F7] py-3 last:border-0">
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[16px] font-semibold leading-snug">{l.name}</p>
                {editPrice === l.key ? (
                  <input autoFocus inputMode="numeric" defaultValue={l.unit_price} className="mt-1 w-28 rounded-lg border border-[#0B57D0] px-2 py-1 text-sm"
                    onBlur={(e) => { const v = Number(e.target.value.replace(/\D/g, '')); if (v >= 0) setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, unit_price: v } : x))); setEditPrice(null); }}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                ) : (
                  <button onClick={() => setEditPrice(l.key)} className="flex items-center gap-1 text-sm font-semibold text-[#0B57D0]">{F(l.unit_price)}<Pencil className="h-3.5 w-3.5" /></button>
                )}
              </div>
              <Stepper value={l.quantity} onChange={(q) => setQty(l.key, q)} />
            </div>
          ))}
        </div>
      )}

      <FreeItemSheet open={free} onClose={() => setFree(false)} onAdd={(name, price, qty) => {
        setFree(false);
        setLines((ls) => [...ls, { key: `f:${Date.now()}`, name, unit_price: price, quantity: qty }]);
      }} />
      <BottomBar className="flex-col gap-2">
        <div className="flex items-baseline justify-between px-1">
          <span className="text-[15px] text-[#5B6472]">Total · {count} article{count > 1 ? 's' : ''}</span>
          <span className="text-[22px] font-bold">{F(total)}</span>
        </div>
        <button className={cn(btnPrimary, 'flex-none')} disabled={!lines.length} onClick={onNext}>{proforma ? 'Continuer vers la proforma' : 'Continuer vers le paiement'}</button>
      </BottomBar>
    </div>
  );
}

export function Stepper({ value, onChange, min = 0, max }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  return (
    <div className="flex shrink-0 items-center overflow-hidden rounded-xl border border-[#D0D5DD]">
      <button aria-label="Moins" disabled={value <= min} onClick={() => onChange(value - 1)} className="flex h-11 w-11 items-center justify-center disabled:opacity-40"><Minus className="h-5 w-5" /></button>
      <span className="w-9 text-center text-[17px] font-bold">{value}</span>
      <button aria-label="Plus" disabled={max != null && value >= max} onClick={() => onChange(value + 1)} className="flex h-11 w-11 items-center justify-center disabled:opacity-40"><Plus className="h-5 w-5" /></button>
    </div>
  );
}

function FreeItemSheet({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (name: string, price: number, qty: number) => void }) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState(1);
  useEffect(() => { if (open) { setName(''); setPrice(''); setQty(1); } }, [open]);
  const ok = name.trim().length >= 2 && Number(price) > 0;
  return (
    <Sheet open={open} onClose={onClose} title="Article hors catalogue" subtitle="Un libellé et un prix suffisent">
      <div className="flex flex-col gap-3 pb-2">
        <Field label="Libellé *"><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Ex. Impression bâche 2 × 1 m" /></Field>
        <Field label="Prix unitaire (F CFA) *"><input value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className={inputCls} placeholder="0" /></Field>
        <div className="flex items-center justify-between"><span className="text-sm font-semibold text-[#344054]">Quantité</span><Stepper value={qty} min={1} onChange={setQty} /></div>
        <button className={btnPrimary} disabled={!ok} onClick={() => onAdd(name.trim(), Number(price), qty)}>Ajouter au panier</button>
      </div>
    </Sheet>
  );
}

const itemsPayload = (lines: Line[]) => lines.map((l) => (l.product_id
  ? { product_id: l.product_id, quantity: l.quantity, unit_price: l.unit_price }
  : l.service_id ? { service_id: l.service_id, quantity: l.quantity, unit_price: l.unit_price }
    : { product_name: l.name, name: l.name, quantity: l.quantity, unit_price: l.unit_price }));

function ClientSummary({ client, lines, total }: { client: Client; lines: Line[]; total: number }) {
  const n = lines.reduce((s, l) => s + l.quantity, 0);
  const name = client?.full_name || 'Client de passage';
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-4">
      <ClientAvatar name={name} />
      <div className="min-w-0 flex-1"><p className="m-0 truncate text-[17px] font-bold">{name}</p><p className="m-0 text-[13px] text-[#5B6472]">{n} article{n > 1 ? 's' : ''}</p></div>
      <p className="m-0 text-xl font-bold">{F(total)}</p>
    </div>
  );
}

// ─── E8 · Paiement ──────────────────────────────────────────────────────────
function StepPay({ client, lines, onDone }: { client: Client; lines: Line[]; onDone: (d: Done) => void }) {
  const [type, setType] = useState<'direct_sale' | 'order'>('direct_sale');
  const [discount, setDiscount] = useState(0);
  const [receive, setReceive] = useState<Receive>('all');
  const [deposit, setDeposit] = useState(0);
  const [method, setMethod] = useState<PayMethodId>('cash');
  const [delivered, setDelivered] = useState(true);
  const [busy, setBusy] = useState(false);
  const sum = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  const total = Math.max(0, sum - Math.min(discount, sum));
  const received = receive === 'all' ? total : receive === 'deposit' ? Math.min(deposit, total) : 0;
  const rest = total - received;
  // Vente directe : le client repart avec ; commande : livrée plus tard par défaut
  useEffect(() => {
    setDelivered(type === 'direct_sale');
    setReceive(type === 'direct_sale' ? 'all' : 'deposit');
    if (type === 'order') setDeposit((d) => d || Math.round(total / 2));
  }, [type]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (receive === 'deposit' && (received <= 0 || received >= total)) return toast.error(received >= total ? 'Montant égal au total : choisissez « Tout »' : 'Indiquez le montant reçu');
    setBusy(true);
    try {
      const base = {
        items: itemsPayload(lines), discount: Math.min(discount, sum), sale_type: type,
        payment_method: received > 0 ? method : null,
        client_id: client?.id, customer_name: client?.full_name, customer_phone: client?.phone || undefined,
      };
      const oneShot = type === 'direct_sale' && received === total && delivered;
      const order = await aSend<{ id: string }>('POST', '/orders', oneShot ? { ...base, initial_status: 'completed' } : base);
      if (!oneShot && (received > 0 || delivered)) {
        try {
          await aSend('PUT', `/orders/${order.id}`, { status: 'completed', delivery_status: delivered ? 'full' : 'none', payment_amount: received, payment_method: method });
        } catch (e) {
          toast.error(`Vente enregistrée, mais ${received > 0 ? "l'encaissement" : 'la livraison'} a échoué : ${errMsg(e)}. Reprenez depuis la vente.`);
          onDone({ id: order.id, total, received: 0, method, delivered: false, client, items: lines.length });
          return;
        }
      }
      onDone({ id: order.id, total, received, method, delivered, client, items: lines.reduce((s, l) => s + l.quantity, 0) });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <ClientSummary client={client} lines={lines} total={total} />
      <Segmented<'direct_sale' | 'order'> value={type} onChange={setType} options={[{ id: 'direct_sale', label: 'Vente directe' }, { id: 'order', label: 'Commande' }]} />
      <Field label="Remise (facultatif)">
        <div className="flex items-center rounded-xl border border-[#D0D5DD] bg-white pr-3">
          <input inputMode="numeric" value={discount || ''} onChange={(e) => setDiscount(Number(e.target.value.replace(/\D/g, '')) || 0)} placeholder="0" className="min-w-0 flex-1 rounded-xl px-3 py-3 text-[16px] outline-none" />
          <span className="text-sm font-semibold text-[#5B6472]">F</span>
        </div>
      </Field>
      <p className="m-0 mt-1 text-[17px] font-bold">Montant reçu maintenant</p>
      <Segmented<Receive> value={receive} onChange={(r) => { setReceive(r); if (r === 'deposit' && !deposit) setDeposit(Math.round(total / 2)); }}
        options={[{ id: 'none', label: 'Rien' }, { id: 'deposit', label: 'Acompte' }, { id: 'all', label: 'Tout' }]} />
      {receive === 'deposit' && <Field label="Montant reçu"><AmountInput value={deposit} max={total} onChange={setDeposit} /></Field>}
      {rest > 0 && <p className="m-0 text-[15px] font-semibold text-[#C2410C]">Reste à encaisser : {F(rest)}</p>}
      {received > 0 && (<><p className="m-0 mt-1 text-[17px] font-bold">Mode de paiement</p><PayMethodGrid value={method} onChange={setMethod} /></>)}
      <label className="flex items-center justify-between gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-4">
        <span><span className="block text-[16px] font-semibold">Livré tout de suite</span><span className="text-[13px] text-[#5B6472]">Sinon, la commande passe « À livrer »</span></span>
        <input type="checkbox" checked={delivered} onChange={(e) => setDelivered(e.target.checked)} className="peer sr-only" />
        <span className={cn('relative h-7 w-12 shrink-0 rounded-full transition', delivered ? 'bg-[#0B57D0]' : 'bg-[#D0D5DD]')}>
          <span className={cn('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition', delivered ? 'left-[22px]' : 'left-0.5')} />
        </span>
      </label>
      <BottomBar>
        <button className={btnPrimary} disabled={busy} onClick={save}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}Enregistrer la vente
        </button>
      </BottomBar>
    </div>
  );
}

// ─── Proforma : récapitulatif puis création ─────────────────────────────────
function StepProforma({ client, lines }: { client: Client; lines: Line[] }) {
  const nav = useNavigate();
  const [discount, setDiscount] = useState(0);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const sum = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  const total = Math.max(0, sum - Math.min(discount, sum));
  const create = async () => {
    if (!client) return toast.error('Une proforma a besoin d\'un client');
    setBusy(true);
    try {
      const inv = await aSend<{ id: string }>('POST', '/invoices/proforma', {
        client_id: client.id, items: itemsPayload(lines), discount: Math.min(discount, sum), notes: notes.trim() || undefined,
      });
      toast.success('Proforma créée');
      nav(`/equipe/ventes/facture/${inv.id}`, { replace: true });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <ClientSummary client={client} lines={lines} total={total} />
      <div className="rounded-2xl border border-[#C7D7FE] bg-[#F5F8FF] p-4 text-[14px] text-[#1E3A8A]">
        <p className="m-0 font-semibold">Proforma : rien n'est vendu</p>
        <p className="m-0">Le stock ne bouge pas. Transformez-la en commande quand le client confirme.</p>
      </div>
      <Field label="Remise (facultatif)">
        <input inputMode="numeric" value={discount || ''} onChange={(e) => setDiscount(Number(e.target.value.replace(/\D/g, '')) || 0)} placeholder="0" className={inputCls} />
      </Field>
      <Field label="Note sur la proforma (facultatif)">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={inputCls} placeholder="Délai, conditions…" />
      </Field>
      <BottomBar>
        <button className={btnPrimary} disabled={busy} onClick={create}>{busy && <Loader2 className="h-5 w-5 animate-spin" />}Créer la proforma · {F(total)}</button>
      </BottomBar>
    </div>
  );
}

// ─── E9 · Vente enregistrée ─────────────────────────────────────────────────
function SaleDone({ d, onNew }: { d: Done; onNew: () => void }) {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const rest = d.total - d.received;
  const name = d.client?.full_name || 'Client de passage';
  const billable = d.received > 0 || d.delivered; // une facture demande un versement ou une livraison
  const summary = useMemo(() => `Bonjour ${d.client?.full_name || ''}, votre achat chez RealTech Print est enregistré (${orderRef(d.id)}) : ${F(d.total)}${d.received ? `, reçu ${F(d.received)}` : ''}${rest > 0 ? `, reste ${F(rest)}` : ''}. Merci !`.replace(/\s+,/, ','), [d, rest]);

  const send = async () => {
    setBusy(true);
    try {
      if (billable) {
        const inv: Invoice = await invoiceForOrder(d.id);
        const how = await shareInvoice(inv);
        if (how === 'downloaded') toast.success('Facture téléchargée : joignez-la dans WhatsApp');
      } else if (d.client?.phone) {
        window.open(waLink(d.client.phone, summary), '_blank', 'noopener');
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-40px)] flex-col pb-6 pt-[calc(env(safe-area-inset-top)+40px)] text-center">
      <span className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-[#DCFCE7] text-[#15803D]"><Check className="h-12 w-12" strokeWidth={2.5} /></span>
      <h1 className="m-0 mt-6 text-2xl font-bold">Vente enregistrée</h1>
      <p className="m-0 mt-2 text-[15px] text-[#5B6472]">{name} · {d.items} article{d.items > 1 ? 's' : ''}.{billable ? ' La facture est prête à envoyer.' : ''}</p>
      <div className="mt-auto flex flex-col gap-2.5 pt-8 text-left">
        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-4 text-[15px]">
          {[
            ['Commande', orderRef(d.id), ''],
            ['Total', F(d.total), 'font-bold'],
            [d.received ? `Reçu (${payName(d.method)})` : 'Reçu', d.received ? F(d.received) : 'Rien', 'text-[#15803D]'],
            ['Reste à encaisser', rest > 0 ? F(rest) : 'Rien', rest > 0 ? 'font-bold text-[#C2410C]' : ''],
            ['Livraison', d.delivered ? 'Livrée' : 'À livrer', 'font-semibold'],
          ].map(([k, v, c]) => (
            <div key={k} className="flex justify-between border-b border-[#F2F4F7] py-2 last:border-0"><span className="text-[#5B6472]">{k}</span><span className={c}>{v}</span></div>
          ))}
        </div>
        {(billable || d.client?.phone) && (
          <button className={btnGreen} disabled={busy} onClick={send}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <MessageCircle className="h-5 w-5" />}{billable ? 'Envoyer la facture sur WhatsApp' : 'Envoyer le récapitulatif sur WhatsApp'}
          </button>
        )}
        <button className={btnOutline} onClick={() => nav(`/equipe/ventes/commande/${d.id}`, { replace: true })}><Eye className="h-5 w-5" />Voir la vente</button>
        <button className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-[#E4E7EC] bg-white text-[17px] font-semibold" onClick={onNew}><Plus className="h-5 w-5" />Nouvelle vente</button>
      </div>
    </div>
  );
}
