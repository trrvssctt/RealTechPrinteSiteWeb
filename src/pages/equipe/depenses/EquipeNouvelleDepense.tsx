// E24 · Nouvelle dépense : catégorie, montant, description, payée avec, photo du reçu
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Image as ImageIcon, Loader2, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { EXPENSE_TILES, orderRef, uploadReceiptPhoto, wGet, wSend, type ExpenseTile, type OrderCard } from '@/lib/equipe';
import { ETopBar } from '../EquipeLayout';
import { AmountInput, BottomBar, Segmented, btnPrimary } from '../ventes/ui';
import { Field, inputCls } from '../ventes/EquipeClient';
import { TILE_LOOK } from './tiles';

const NO_RECEIPT = ['Reçu perdu', 'Pas de reçu donné', 'Autre raison'];

export default function EquipeNouvelleDepense() {
  const nav = useNavigate();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [tile, setTile] = useState<ExpenseTile | null>(null);
  const [amount, setAmount] = useState(0);
  const [description, setDescription] = useState('');
  const [paidWith, setPaidWith] = useState<'caisse' | 'perso'>('caisse');
  const [receipt, setReceipt] = useState<{ url: string; source: 'camera' | 'galerie' } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [noReceipt, setNoReceipt] = useState<string | null>(null);
  const [otherReason, setOtherReason] = useState('');
  const [orders, setOrders] = useState<OrderCard[]>([]);
  const [orderId, setOrderId] = useState('');
  const [busy, setBusy] = useState(false);

  // Commandes récentes à lier (une course de livraison, des fournitures pour un client…)
  useEffect(() => {
    Promise.all([wGet<OrderCard[]>('/orders?tab=deliver&limit=15'), wGet<OrderCard[]>('/orders?tab=delivered&limit=15')])
      .then(([a, b]) => setOrders([...a, ...b].filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i)))
      .catch(() => {});
  }, []);

  const pick = async (file: File | undefined, source: 'camera' | 'galerie') => {
    if (!file) return;
    setUploading(true);
    try {
      setReceipt({ url: await uploadReceiptPhoto(file), source });
      setNoReceipt(null);
    } catch (e) { toast.error(errMsg(e)); } finally { setUploading(false); }
  };

  const reason = noReceipt === 'Autre raison' ? otherReason.trim() : noReceipt;
  const ok = tile && amount > 0 && description.trim().length >= 3 && (receipt || (reason && reason.length >= 3)) && !uploading;
  const send = async () => {
    setBusy(true);
    try {
      await wSend('/expenses', {
        tile, amount, description: description.trim(), paid_with: paidWith, order_id: orderId || null,
        receipt_url: receipt?.url || null, receipt_source: receipt?.source || null, no_receipt_reason: receipt ? null : reason,
      });
      toast.success('Dépense envoyée au patron');
      nav('/equipe/moi/depenses', { replace: true });
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-4 pb-28">
      <ETopBar title="Nouvelle dépense" />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { pick(e.target.files?.[0], 'camera'); e.target.value = ''; }} />
      <input ref={gallery} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0], 'galerie'); e.target.value = ''; }} />

      <div>
        <p className="m-0 mb-2 text-[16px] font-semibold">Catégorie</p>
        <div className="grid grid-cols-3 gap-2.5">
          {EXPENSE_TILES.map((t) => {
            const L = TILE_LOOK[t.id];
            const on = tile === t.id;
            return (
              <button key={t.id} onClick={() => setTile(t.id)}
                className={cn('flex flex-col items-center gap-1.5 rounded-2xl border bg-white px-1 py-3', on ? 'border-2 border-[#0B57D0] bg-[#F5F8FF]' : 'border-[#E4E7EC]')}>
                <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', L.tone)}><L.icon className="h-5 w-5" /></span>
                <span className="text-[14px] font-semibold">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <Field label="Montant"><AmountInput value={amount} onChange={setAmount} /></Field>
      <Field label="Description courte">
        <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} placeholder="Ex. Taxi pour livrer Teranga Sport" maxLength={300} />
      </Field>
      <Field label="Payée avec">
        <Segmented<'caisse' | 'perso'> value={paidWith} onChange={setPaidWith} options={[{ id: 'caisse', label: 'La caisse' }, { id: 'perso', label: 'Mon argent' }]} />
      </Field>
      {paidWith === 'perso' && <p className="-mt-2 m-0 text-[13px] text-[#5B6472]">Une fois validée, le patron vous la rembourse.</p>}

      {/* Reçu */}
      {receipt ? (
        <div className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3">
          <img src={receipt.url} alt="Reçu" className="h-14 w-14 rounded-xl object-cover" />
          <div className="min-w-0 flex-1"><p className="m-0 font-semibold">Photo du reçu</p><p className="m-0 text-sm text-[#15803D]">Photo ajoutée</p></div>
          <button onClick={() => camera.current?.click()} className="px-2 text-[15px] font-semibold text-[#0B57D0]">Refaire</button>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-3.5">
          <p className="m-0 font-semibold">Photo du reçu</p>
          <p className="m-0 text-[13px] text-[#5B6472]">Le patron la regarde avant de valider.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button disabled={uploading} onClick={() => camera.current?.click()} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0B57D0] text-[15px] font-semibold text-white disabled:opacity-60">
              {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}Prendre en photo
            </button>
            <button disabled={uploading} onClick={() => gallery.current?.click()} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-[#D0D5DD] text-[15px] font-semibold text-[#344054] disabled:opacity-60">
              <ImageIcon className="h-5 w-5" />Galerie
            </button>
          </div>
          {noReceipt === null ? (
            <button onClick={() => setNoReceipt('')} className="mt-3 text-sm font-semibold text-[#5B6472] underline">Je n'ai pas de reçu</button>
          ) : (
            <div className="mt-3 flex flex-col gap-2 border-t border-[#F2F4F7] pt-3">
              <div className="flex items-center justify-between"><span className="text-sm font-semibold text-[#344054]">Pourquoi pas de reçu ?</span>
                <button aria-label="Fermer" onClick={() => setNoReceipt(null)}><X className="h-4 w-4 text-[#98A2B3]" /></button></div>
              <div className="flex flex-wrap gap-2">
                {NO_RECEIPT.map((r) => (
                  <button key={r} onClick={() => setNoReceipt(r)} className={cn('rounded-full border px-3 py-1.5 text-sm font-semibold', noReceipt === r ? 'border-[#0B57D0] bg-[#EAF1FE] text-[#0B57D0]' : 'border-[#D0D5DD] bg-white')}>{r}</button>
                ))}
              </div>
              {noReceipt === 'Autre raison' && <input value={otherReason} onChange={(e) => setOtherReason(e.target.value)} className={inputCls} placeholder="Expliquez en quelques mots" />}
              <p className="m-0 text-[13px] text-[#B54708]">Le patron verra que la dépense n'a pas de reçu.</p>
            </div>
          )}
        </div>
      )}

      {orders.length > 0 && (
        <Field label="Pour une commande (facultatif)">
          <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className={inputCls}>
            <option value="">Aucune</option>
            {orders.map((o) => <option key={o.id} value={o.id}>{orderRef(o.id)} · {o.client_name}</option>)}
          </select>
        </Field>
      )}

      <BottomBar>
        <button className={btnPrimary} disabled={!ok || busy} onClick={send}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}Envoyer au patron
        </button>
      </BottomBar>
    </div>
  );
}
