// E10 · Détail d'une commande, E11 · Encaisser, E12 · Livrer, E14 · Demander l'annulation
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Banknote, Camera, Check, CheckCircle2, FileText, Info, Loader2, MessageCircle, Phone, Send, Share2, Truck, User } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { uploadPhoto } from '@/lib/portail';
import { F, aSend, due, fmtPhone, orderRef, orderState, payName, telLink, waLink, wGet, wSend, type OrderDetail, type PayMethodId } from '@/lib/equipe';
import { invoiceForOrder, shareInvoice } from '@/lib/equipeShare';
import { ETopBar } from '../EquipeLayout';
import { AmountInput, BottomBar, ClientAvatar, PayBar, PayMethodGrid, Pill, Sheet, btnGreen, btnOutline, btnPrimary, placedLabel } from './ui';
import { ClientLink, inputCls } from './EquipeClient';
import { Stepper } from './EquipeNouvelleVente';
import { Spinner } from './EquipeVentes';

function useOrder(id: string) {
  const [o, setO] = useState<OrderDetail | null>(null);
  const load = useCallback(() => { wGet<OrderDetail>(`/orders/${id}`).then(setO).catch((e) => toast.error(errMsg(e))); }, [id]);
  useEffect(load, [load]);
  return { o, load };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Facture ou récapitulatif envoyé au client sur WhatsApp. */
async function sendToClient(o: OrderDetail) {
  if (o.paid > 0 || o.delivery !== 'none') {
    const how = await shareInvoice(await invoiceForOrder(o.id));
    if (how === 'downloaded') toast.success('Facture téléchargée : joignez-la dans WhatsApp');
  } else if (o.client_phone) {
    window.open(waLink(o.client_phone, `Bonjour ${o.client_name}, votre commande ${orderRef(o.id)} chez RealTech Print : ${F(o.total)}. Merci !`), '_blank', 'noopener');
  } else {
    toast.error('Pas de numéro pour ce client');
  }
}

// ─── E10 ────────────────────────────────────────────────────────────────────
export default function EquipeCommande() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { o, load } = useOrder(id);
  const [pay, setPay] = useState(false);
  const [busy, setBusy] = useState<'invoice' | 'wa' | null>(null);

  if (!o) return <><ETopBar title="Commande" back="/equipe/ventes" /><Spinner /></>;
  const rest = due(o);
  const st = orderState(o);
  const cancelled = o.status === 'cancelled';
  const req = o.cancel_request;
  const pendingReq = req?.status === 'EN_ATTENTE';
  const canDeliver = !cancelled && !pendingReq && o.delivery !== 'full';
  const canPay = !cancelled && !pendingReq && rest > 0;

  const invoice = async () => {
    if (o.invoice) return nav(`/equipe/ventes/facture/${o.invoice.id}`);
    if (o.paid <= 0 && o.delivery === 'none') return toast.info('Encaissez ou livrez d\'abord : la facture suit le paiement ou la livraison.');
    setBusy('invoice');
    try { nav(`/equipe/ventes/facture/${(await invoiceForOrder(o.id)).id}`); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };
  const wa = async () => {
    setBusy('wa');
    try { await sendToClient(o); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };

  // Suivi : vente, versements, livraisons, solde
  const steps: { done: boolean; title: string; sub: string }[] = [
    { done: true, title: 'Vente enregistrée', sub: capital(placedLabel(o.placed_at)) },
    ...o.payments.map((p, i) => ({
      done: true,
      title: `${i === o.payments.length - 1 && rest <= 0 ? (o.payments.length === 1 ? 'Payé' : 'Solde reçu') : i === 0 ? 'Acompte reçu' : 'Versement reçu'}${p.method ? ` · ${payName(p.method)}` : ''}`,
      sub: `${F(p.amount)} · ${placedLabel(p.paid_at)}${p.by_name ? ` · ${p.by_name}` : ''}`,
    })),
    ...(o.deliveries.length
      ? o.deliveries.map((d) => ({ done: true, title: d.items.length ? `Livraison · ${d.items.reduce((s, i) => s + i.qty, 0)} article(s)` : 'Livraison', sub: [placedLabel(d.at), d.by, d.handed_to && `remis à ${d.handed_to}`].filter(Boolean).join(' · ') }))
      : [{ done: o.delivery === 'full', title: 'Livraison', sub: o.delivery === 'full' ? 'Livrée' : o.delivery === 'partial' ? 'Livrée en partie' : 'Pas encore livrée' }]),
    ...(o.delivery === 'partial' && o.deliveries.length ? [{ done: false, title: 'Reste à livrer', sub: 'Livraison partielle' }] : []),
    { done: rest <= 0, title: 'Paiement complet', sub: rest > 0 ? `Reste ${F(rest)}` : 'Soldée' },
  ];

  return (
    <div className="pb-28">
      <ETopBar title={orderRef(o.id)} back="/equipe/ventes"
        right={<button aria-label="Partager" onClick={wa} className="flex h-10 w-10 items-center justify-center">{busy === 'wa' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Share2 className="h-5 w-5" />}</button>} />
      <div className="flex flex-col gap-3">
        {cancelled && (
          <Banner tone="gray" title="Vente annulée">{o.cancel_reason || 'Annulée par la direction.'}</Banner>
        )}
        {pendingReq && (
          <Banner tone="violet" title="Annulation demandée">{capital(placedLabel(req.created_at))}{req.by_name ? ` par ${req.by_name}` : ''} · en attente du patron. Encaissement et livraison sont suspendus.</Banner>
        )}
        {req?.status === 'REFUSEE' && !cancelled && (
          <Banner tone="red" title="Annulation refusée par le patron">{req.decision_note || 'Sans motif.'}</Banner>
        )}

        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] text-[#5B6472]">{capital(placedLabel(o.placed_at))}{o.created_by_name ? ` · par ${o.created_by_name.split(' ')[0]}` : ''}</span>
            <Pill tone={st.tone}>{st.label}</Pill>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <ClientLink id={o.client_id}><ClientAvatar name={o.client_name} /></ClientLink>
            <ClientLink id={o.client_id}>
              <div className="min-w-0"><p className="m-0 truncate text-[17px] font-bold">{o.client_name}</p><p className="m-0 text-[13px] text-[#5B6472]">{fmtPhone(o.client_phone) || 'Sans numéro'}</p></div>
            </ClientLink>
            {o.client_phone && (
              <div className="ml-auto flex gap-2">
                <a aria-label="Appeler" href={telLink(o.client_phone)} className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E7EC] text-[#101828]"><Phone className="h-5 w-5" /></a>
                <a aria-label="WhatsApp" href={waLink(o.client_phone)} target="_blank" rel="noreferrer" className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E7EC] text-[#101828]"><MessageCircle className="h-5 w-5" /></a>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-4">
          <p className="m-0 border-b border-[#F2F4F7] pb-2 text-[17px] font-bold">Articles</p>
          {o.items.map((it) => (
            <div key={it.id} className="flex justify-between gap-3 border-b border-[#F2F4F7] py-3">
              <div className="min-w-0">
                <p className="m-0 text-[16px] font-semibold leading-snug">{it.name}</p>
                <p className="m-0 text-[13px] text-[#5B6472]">
                  {it.quantity} × {F(it.unit_price)}
                  {it.delivered_qty != null && o.delivery === 'partial' && ` · livré ${it.delivered_qty}/${it.quantity}`}
                </p>
              </div>
              <p className="m-0 shrink-0 text-[16px] font-bold">{F(it.total)}</p>
            </div>
          ))}
          <div className="flex flex-col gap-1.5 pt-3 text-[15px]">
            {o.discount > 0 && <Row k="Remise" v={`− ${F(o.discount)}`} />}
            <Row k="Total" v={F(o.total)} strong />
            <Row k="Déjà payé" v={F(o.paid)} cls="text-[#15803D]" />
            {!cancelled && <Row k="Reste à payer" v={F(rest)} cls={rest > 0 ? 'font-bold text-[#C2410C]' : 'text-[#15803D]'} />}
            {!cancelled && <PayBar total={o.total} paid={o.paid} className="mt-1" />}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-4">
          <p className="m-0 mb-3 text-[17px] font-bold">Suivi</p>
          {steps.map((s, i) => (
            <div key={i} className="relative flex gap-3 pb-4 last:pb-0">
              {i < steps.length - 1 && <span className={cn('absolute left-[11px] top-6 h-full w-0.5', s.done && steps[i + 1].done ? 'bg-[#15803D]' : 'bg-[#E4E7EC]')} />}
              <span className={cn('z-[1] flex h-6 w-6 shrink-0 items-center justify-center rounded-full', s.done ? 'bg-[#15803D] text-white' : 'border-2 border-[#D0D5DD] bg-white')}>
                {s.done && <Check className="h-4 w-4" strokeWidth={3} />}
              </span>
              <div className="min-w-0">
                <p className={cn('m-0 text-[16px] font-semibold', !s.done && 'text-[#5B6472]')}>{s.title}</p>
                <p className="m-0 text-[13px] text-[#5B6472]">{s.sub}</p>
              </div>
            </div>
          ))}
          {o.deliveries.some((d) => d.proof_url) && (
            <div className="mt-3 flex gap-2">
              {o.deliveries.filter((d) => d.proof_url).map((d, i) => (
                <a key={i} href={d.proof_url!} target="_blank" rel="noreferrer"><img src={d.proof_url!} alt="Bon signé" className="h-16 w-16 rounded-lg border object-cover" /></a>
              ))}
            </div>
          )}
        </div>

        {!cancelled && (
          <div className="grid grid-cols-2 gap-2.5">
            <button onClick={invoice} disabled={busy === 'invoice'} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#0B57D0] bg-white font-semibold text-[#0B57D0] disabled:opacity-50">
              {busy === 'invoice' ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileText className="h-5 w-5" />}{o.invoice ? 'Voir la facture' : 'Faire la facture'}
            </button>
            <button onClick={wa} disabled={busy === 'wa'} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#0B57D0] bg-white font-semibold text-[#0B57D0] disabled:opacity-50">
              <MessageCircle className="h-5 w-5" />WhatsApp
            </button>
          </div>
        )}
        {!cancelled && !pendingReq && (
          <button onClick={() => nav(`/equipe/ventes/commande/${o.id}/annuler`)} className="py-2 text-[16px] font-semibold text-[#B42318]">Demander l'annulation</button>
        )}
      </div>

      {(canPay || canDeliver) && (
        <BottomBar>
          {canPay && <button className={canDeliver ? btnOutline : btnPrimary} onClick={() => setPay(true)}><Banknote className="h-5 w-5" />Encaisser</button>}
          {canDeliver && <button className={btnPrimary} onClick={() => nav(`/equipe/ventes/commande/${o.id}/livrer`)}><Truck className="h-5 w-5" />Livrer</button>}
        </BottomBar>
      )}
      <PaySheet o={o} open={pay} onClose={() => setPay(false)} onDone={() => { setPay(false); load(); }} />
    </div>
  );
}

function Row({ k, v, strong, cls }: { k: string; v: string; strong?: boolean; cls?: string }) {
  return <div className="flex justify-between"><span className="text-[#5B6472]">{k}</span><span className={cn(strong && 'font-bold', cls)}>{v}</span></div>;
}

function Banner({ tone, title, children }: { tone: 'gray' | 'violet' | 'red' | 'blue' | 'orange'; title: string; children: React.ReactNode }) {
  const c = {
    gray: 'border-[#E4E7EC] bg-[#F2F4F7] text-[#344054]', violet: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#5B21B6]',
    red: 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]', blue: 'border-[#C7D7FE] bg-[#F5F8FF] text-[#1E3A8A]', orange: 'border-[#FED7AA] bg-[#FFF4E8] text-[#9A3412]',
  }[tone];
  return (
    <div className={cn('flex gap-3 rounded-2xl border p-4 text-[14px]', c)}>
      <Info className="mt-0.5 h-5 w-5 shrink-0" />
      <div><p className="m-0 font-semibold">{title}</p><div>{children}</div></div>
    </div>
  );
}

// ─── E11 · Encaisser ────────────────────────────────────────────────────────
function PaySheet({ o, open, onClose, onDone }: { o: OrderDetail; open: boolean; onClose: () => void; onDone: () => void }) {
  const rest = due(o);
  const [amount, setAmount] = useState(rest);
  const [method, setMethod] = useState<PayMethodId>('cash');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setAmount(rest); setMethod((o.last_method as PayMethodId) || 'cash'); } }, [open, rest, o.last_method]);

  const confirm = async () => {
    if (amount <= 0) return toast.error('Indiquez le montant reçu');
    setBusy(true);
    try {
      await aSend('PUT', `/orders/${o.id}`, { status: 'completed', delivery_status: 'none', payment_amount: amount, payment_method: method });
      const left = rest - amount;
      toast.success(`${F(amount)} encaissés${left > 0 ? ` · reste ${F(left)}` : ' · vente soldée'}`, o.client_phone ? {
        action: { label: 'Envoyer le reçu', onClick: () => window.open(waLink(o.client_phone!, `Bonjour ${o.client_name}, RealTech Print a bien reçu ${F(amount)} (${payName(method)}) pour la commande ${orderRef(o.id)}.${left > 0 ? ` Reste à payer : ${F(left)}.` : ' Votre commande est soldée.'} Merci !`), '_blank', 'noopener') },
        duration: 8000,
      } : undefined);
      onDone();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Encaisser" subtitle={`${o.client_name} · ${orderRef(o.id)}`}>
      <div className="flex flex-col gap-3 pb-2">
        <div className="rounded-2xl border border-[#E4E7EC] p-4">
          <div className="flex justify-between"><span className="text-[15px] text-[#5B6472]">Reste dû</span><span className="text-lg font-bold text-[#C2410C]">{F(rest)}</span></div>
          <PayBar total={o.total} paid={o.paid} className="mt-2" />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-[#344054]">Montant reçu</span>
          <AmountInput value={amount} max={rest} onChange={setAmount} />
          <span className="text-[13px] text-[#5B6472]">Jamais plus que le reste dû.</span>
        </div>
        <PayMethodGrid value={method} onChange={setMethod} />
        <button className={btnPrimary} disabled={busy || amount <= 0} onClick={confirm}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}Confirmer {F(amount)}
        </button>
      </div>
    </Sheet>
  );
}

// ─── E12 · Livrer ───────────────────────────────────────────────────────────
export function EquipeLivrer() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { o } = useOrder(id);
  const [now, setNow] = useState<Record<string, number>>({});
  const [to, setTo] = useState('');
  const [proof, setProof] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState<'all' | 'part' | null>(null);
  const file = useRef<HTMLInputElement>(null);

  // Par défaut : tout ce qui reste à livrer
  const lines = (o?.items || []).filter((it) => it.product_id).map((it) => ({ ...it, left: Math.max(0, it.quantity - (it.delivered_qty || 0)) })).filter((it) => it.left > 0);
  useEffect(() => { if (o) setNow(Object.fromEntries(lines.map((l) => [l.product_id!, l.left]))); }, [o]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!o) return <><ETopBar title="Livrer la commande" /><Spinner /></>;
  if (o.status === 'cancelled' || o.cancel_request?.status === 'EN_ATTENTE' || o.delivery === 'full') {
    return (
      <>
        <ETopBar title="Livrer la commande" subtitle={orderRef(o.id)} />
        <Banner tone="gray" title="Rien à livrer">{o.status === 'cancelled' ? 'Cette vente est annulée.' : o.delivery === 'full' ? 'Tout est déjà livré.' : 'Une annulation est demandée : attendez la réponse du patron.'}</Banner>
      </>
    );
  }
  const rest = due(o);
  const all = lines.every((l) => (now[l.product_id!] || 0) >= l.left);
  const chosen = lines.reduce((s, l) => s + (now[l.product_id!] || 0), 0);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    try { setProof(await uploadPhoto(f)); } catch (e) { toast.error(errMsg(e)); } finally { setUploading(false); }
  };
  const send = async (full: boolean) => {
    if (!full && chosen === 0) return toast.error('Indiquez au moins un article livré');
    setBusy(full ? 'all' : 'part');
    try {
      const body: Record<string, unknown> = {
        status: 'completed', payment_amount: 0, handed_to: to.trim() || undefined, proof_url: proof || undefined,
        delivery_status: full || all ? 'full' : 'partial',
      };
      // Quantités TOTALES livrées par produit (déjà livré + maintenant)
      if (!full && !all) {
        body.delivered_items = (o.items || []).filter((it) => it.product_id).map((it) => ({
          product_id: it.product_id, quantity: (it.delivered_qty || 0) + (now[it.product_id!] || 0),
        })).filter((d) => d.quantity > 0);
      }
      await aSend('PUT', `/orders/${o.id}`, body);
      toast.success(full || all ? 'Commande livrée' : 'Livraison partielle enregistrée');
      nav(`/equipe/ventes/commande/${o.id}`, { replace: true });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="pb-28">
      <ETopBar title="Livrer la commande" subtitle={`${orderRef(o.id)} · ${o.client_name}`} />
      <div className="flex flex-col gap-3">
        <button className={btnGreen} disabled={!!busy} onClick={() => send(true)}>
          {busy === 'all' ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}Tout est livré
        </button>
        {lines.length > 0 && (
          <>
            <p className="m-0 text-center text-[14px] text-[#5B6472]">ou indiquez ce qui part, article par article</p>
            <div className="rounded-2xl border border-[#E4E7EC] bg-white p-4">
              <p className="m-0 border-b border-[#F2F4F7] pb-2 text-[17px] font-bold">Livraison partielle</p>
              {lines.map((l) => (
                <div key={l.id} className="flex items-center gap-3 border-b border-[#F2F4F7] py-3 last:border-0">
                  <div className="min-w-0 flex-1">
                    <p className="m-0 text-[16px] font-semibold leading-snug">{l.name}</p>
                    <p className="m-0 text-[13px] text-[#5B6472]">{l.delivered_qty ? `déjà livré ${l.delivered_qty} · ` : ''}reste {l.left}</p>
                  </div>
                  <Stepper value={now[l.product_id!] || 0} max={l.left} onChange={(n) => setNow((m) => ({ ...m, [l.product_id!]: n }))} />
                </div>
              ))}
            </div>
          </>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-[#344054]">Remis à</span>
          <div className="flex items-center gap-2 rounded-xl border border-[#D0D5DD] bg-white px-3">
            <User className="h-5 w-5 text-[#5B6472]" />
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Nom de la personne (facultatif)" className="min-w-0 flex-1 py-3 text-[16px] outline-none" />
          </div>
        </label>
        <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} />
        {proof ? (
          <div className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3">
            <img src={proof} alt="Bon signé" className="h-16 w-16 rounded-lg object-cover" />
            <span className="flex-1 text-[15px] font-semibold">Photo du bon signé</span>
            <button onClick={() => setProof(null)} className="text-sm font-semibold text-[#B42318]">Retirer</button>
          </div>
        ) : (
          <button onClick={() => file.current?.click()} disabled={uploading} className="flex items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-[#84A9F0] bg-[#F5F8FF] py-4 text-[16px] font-semibold text-[#0B57D0]">
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}Photo du bon signé (facultatif)
          </button>
        )}
        {rest > 0 && (
          <div className="flex gap-3 rounded-2xl border border-[#FED7AA] bg-[#FFF4E8] p-4 text-[#9A3412]">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div><p className="m-0 font-semibold">Le client doit encore {F(rest)}</p><p className="m-0 text-sm">Vous pouvez livrer et encaisser plus tard.</p></div>
          </div>
        )}
      </div>
      {lines.length > 0 && (
        <BottomBar>
          <button className={btnPrimary} disabled={!!busy || chosen === 0} onClick={() => send(false)}>
            {busy === 'part' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Truck className="h-5 w-5" />}{all ? 'Confirmer la livraison' : 'Confirmer la livraison partielle'}
          </button>
        </BottomBar>
      )}
    </div>
  );
}

// ─── E14 · Demander l'annulation ────────────────────────────────────────────
const REASONS = [
  { id: 'changed_mind', label: "Le client a changé d'avis", hint: 'Rien n\'a été livré' },
  { id: 'entry_error', label: 'Erreur de saisie', hint: 'Mauvais client ou mauvais article' },
  { id: 'other', label: 'Autre raison', hint: 'À expliquer ci-dessous' },
] as const;
export function EquipeAnnuler() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { o } = useOrder(id);
  const [code, setCode] = useState<string>('changed_mind');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  if (!o) return <><ETopBar title="Demander l'annulation" /><Spinner /></>;
  const n = o.items.reduce((s, i) => s + i.quantity, 0);

  const send = async () => {
    if (text.trim().length < 3) return toast.error('Expliquez la raison en quelques mots');
    setBusy(true);
    try {
      await wSend(`/orders/${o.id}/cancel-request`, { reason_code: code, reason: text.trim() });
      toast.success('Demande envoyée au patron');
      nav(`/equipe/ventes/commande/${o.id}`, { replace: true });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-28">
      <ETopBar title="Demander l'annulation" subtitle={orderRef(o.id)} />
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-4">
          <ClientAvatar name={o.client_name} />
          <div className="min-w-0 flex-1"><p className="m-0 truncate text-[17px] font-bold">{o.client_name}</p><p className="m-0 text-[13px] text-[#5B6472]">{n} article{n > 1 ? 's' : ''} · {orderRef(o.id)}</p></div>
          <p className="m-0 text-lg font-bold">{F(o.total)}</p>
        </div>
        <Banner tone="blue" title="C'est le patron qui annule">Votre demande part dans son onglet Valider. La vente reste visible avec « Annulation demandée ».</Banner>
        <p className="m-0 mt-1 text-[17px] font-bold">Pourquoi annuler ?</p>
        {REASONS.map((r) => (
          <button key={r.id} onClick={() => setCode(r.id)} className={cn('flex items-center gap-3 rounded-2xl border bg-white p-4 text-left', code === r.id ? 'border-2 border-[#0B57D0]' : 'border-[#E4E7EC]')}>
            <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2', code === r.id ? 'border-[#0B57D0]' : 'border-[#98A2B3]')}>
              {code === r.id && <span className="h-3 w-3 rounded-full bg-[#0B57D0]" />}
            </span>
            <span><span className="block text-[16px] font-semibold">{r.label}</span><span className="text-[13px] text-[#5B6472]">{r.hint}</span></span>
          </button>
        ))}
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-[#344054]">Précision *</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className={inputCls} placeholder="Expliquez en quelques mots" />
        </label>
        <p className="m-0 text-[13px] text-[#5B6472]">
          Suivez la réponse dans Moi › Mes demandes.{o.paid > 0 ? ` L'argent déjà reçu (${F(o.paid)}) sera à rendre si le patron accepte.` : ''}
        </p>
      </div>
      <BottomBar>
        <button className="flex h-14 items-center justify-center rounded-2xl border-[1.5px] border-[#0B57D0] px-5 text-[17px] font-semibold text-[#0B57D0]" onClick={() => nav(-1)}>Retour</button>
        <button className="flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#DC2626] text-[17px] font-semibold text-white disabled:opacity-50" disabled={busy} onClick={send}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}Envoyer au patron
        </button>
      </BottomBar>
    </div>
  );
}

