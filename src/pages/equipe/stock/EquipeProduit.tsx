// E17 · Fiche produit (lecture seule) · E21 · Demande de suppression
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ClipboardCheck, Clock, Info, Loader2, Trash2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { F, wGet, wSend, type ProductDetail } from '@/lib/equipe';
import { ETopBar } from '../EquipeLayout';
import { Sheet, btnOutline, btnPrimary } from '../ventes/ui';
import { Spinner } from '../ventes/EquipeVentes';
import { inputCls } from '../ventes/EquipeClient';
import { ProductThumb, StockPill } from './ui';

const DELETE_REASONS = [
  { id: 'not_sold', label: 'Plus vendu' },
  { id: 'duplicate', label: 'Doublon' },
  { id: 'creation_error', label: 'Erreur de création' },
  { id: 'other', label: 'Autre' },
] as const;
const reasonLabel = (id: string) => DELETE_REASONS.find((r) => r.id === id)?.label || id;
const when = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

export default function EquipeProduit() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const [p, setP] = useState<ProductDetail | null>(null);
  const [photo, setPhoto] = useState(0);
  const [del, setDel] = useState(false);
  const [counting, setCounting] = useState(false);
  const load = useCallback(() => {
    wGet<ProductDetail>(`/products/${id}`).then(setP).catch((e) => { toast.error(errMsg(e)); nav('/equipe/stock', { replace: true }); });
  }, [id, nav]);
  useEffect(load, [load]);

  if (!p) return <><ETopBar title="Produit" back="/equipe/stock" /><Spinner /></>;
  const photos = p.images.length ? p.images : p.image_url ? [p.image_url] : [];
  const req = p.delete_request;
  const pending = req?.status === 'EN_ATTENTE';

  const count = async () => {
    setCounting(true);
    try {
      const inv = await wSend<{ id: string }>('/inventories', { scope: 'products', product_ids: [p.id] });
      nav(`/equipe/stock/inventaire/${inv.id}`);
    } catch (e) { toast.error(errMsg(e)); setCounting(false); }
  };

  return (
    <div className="flex flex-col gap-3 pb-4">
      <ETopBar title={p.name} subtitle={[p.sku, p.category_name].filter(Boolean).join(' · ') || undefined} back="/equipe/stock" />

      {pending && (
        <div className="flex gap-3 rounded-2xl border border-[#FEDF89] bg-[#FFFAEB] p-3.5 text-[14px] text-[#93370D]">
          <Clock className="h-5 w-5 shrink-0" />
          <p className="m-0"><b>Suppression demandée</b> le {when(req.created_at)}{req.by_name ? ` par ${req.by_name}` : ''} · {reasonLabel(req.reason_code)}{req.reason ? ` : « ${req.reason} »` : ''}. Le produit reste en vente tant que le patron n'a pas répondu.</p>
        </div>
      )}
      {req?.status === 'REFUSEE' && (
        <div className="flex gap-3 rounded-2xl border border-[#E4E7EC] bg-[#F9FAFB] p-3.5 text-[14px] text-[#344054]">
          <XCircle className="h-5 w-5 shrink-0 text-[#B42318]" />
          <p className="m-0"><b>Suppression refusée</b> le {when(req.created_at)}{req.decision_note ? ` : « ${req.decision_note} »` : ''}</p>
        </div>
      )}

      {/* Photos */}
      <div className="overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white">
        {photos.length ? (
          <img src={photos[photo] || photos[0]} alt={p.name} className="aspect-square w-full object-contain" />
        ) : (
          <div className="flex aspect-[2/1] flex-col items-center justify-center gap-2 text-[#98A2B3]">
            <ProductThumb name={p.name} url={null} className="h-20 w-20" />
            <span className="text-sm">Pas encore de photo</span>
          </div>
        )}
        {photos.length > 1 && (
          <div className="flex gap-2 overflow-x-auto border-t border-[#F2F4F7] p-2.5">
            {photos.map((u, i) => (
              <button key={u + i} onClick={() => setPhoto(i)} className={cn('shrink-0 overflow-hidden rounded-lg border-2', i === photo ? 'border-[#0B57D0]' : 'border-transparent')}>
                <img src={u} alt="" className="h-14 w-14 object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-3.5">
          <p className="m-0 text-[13px] text-[#5B6472]">Prix de vente</p>
          <p className="m-0 text-[20px] font-bold">{F(p.price)}</p>
          <p className="m-0 text-xs text-[#5B6472]">TTC{p.tva_rate != null ? ` · TVA ${p.tva_rate} %` : ''}</p>
        </div>
        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-3.5">
          <p className="m-0 text-[13px] text-[#5B6472]">En stock</p>
          <p className="m-0 text-[20px] font-bold">{p.stock}</p>
          <div className="flex flex-wrap items-center gap-1.5"><StockPill p={p} /><span className="text-xs text-[#5B6472]">seuil {p.threshold}</span></div>
        </div>
      </div>

      {(!p.is_active || p.featured) && (
        <p className="m-0 text-[13px] text-[#5B6472]">{!p.is_active ? 'Masqué sur le site' : ''}{!p.is_active && p.featured ? ' · ' : ''}{p.featured ? 'Produit vedette' : ''}</p>
      )}
      {(p.short_description || p.description) && (
        <div className="rounded-2xl border border-[#E4E7EC] bg-white p-3.5 text-[15px]">
          {p.short_description && <p className="m-0 font-semibold">{p.short_description}</p>}
          {p.description && <p className="m-0 mt-1 whitespace-pre-line text-[#344054]">{p.description}</p>}
        </div>
      )}

      <h2 className="m-0 mt-1 text-[17px] font-bold">Derniers mouvements</h2>
      {p.movements.length === 0 ? <p className="m-0 text-sm text-[#5B6472]">Aucun mouvement pour le moment.</p> : (
        <div className="divide-y divide-[#F2F4F7] rounded-2xl border border-[#E4E7EC] bg-white">
          {p.movements.map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[15px] font-semibold">{m.label}</p>
                <p className="m-0 truncate text-xs text-[#5B6472]">{[when(m.at), m.reason, m.by].filter(Boolean).join(' · ')}</p>
              </div>
              <span className={cn('text-[16px] font-bold', m.delta > 0 ? 'text-[#15803D]' : 'text-[#B42318]')}>{m.delta > 0 ? `+${m.delta}` : m.delta}</span>
            </div>
          ))}
        </div>
      )}

      <p className="m-0 flex items-center gap-2 text-[13px] text-[#5B6472]"><Info className="h-4 w-4 shrink-0" />Pour corriger une information, demandez au patron.</p>

      <button className={btnPrimary} disabled={counting} onClick={count}>
        {counting ? <Loader2 className="h-5 w-5 animate-spin" /> : <ClipboardCheck className="h-5 w-5" />}Compter ce produit
      </button>
      {!pending && (
        <button className={cn(btnOutline, 'border-[#FDA29B] text-[#B42318]')} onClick={() => setDel(true)}>
          <Trash2 className="h-5 w-5" />Demander la suppression
        </button>
      )}
      <DeleteSheet open={del} onClose={() => setDel(false)} product={p} onSent={() => { setDel(false); load(); }} />
    </div>
  );
}

function DeleteSheet({ open, onClose, product, onSent }: { open: boolean; onClose: () => void; product: ProductDetail; onSent: () => void }) {
  const [code, setCode] = useState<string>('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setCode(''); setReason(''); } }, [open]);
  const ok = code && (code !== 'other' || reason.trim().length >= 3);
  const send = async () => {
    setBusy(true);
    try {
      await wSend(`/products/${product.id}/delete-request`, { reason_code: code, reason: reason.trim() });
      toast.success('Demande envoyée au patron');
      onSent();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Demander la suppression" subtitle={product.name}>
      <div className="flex flex-col gap-3 pb-2">
        <p className="m-0 text-sm font-semibold text-[#344054]">Pourquoi ?</p>
        <div className="grid grid-cols-2 gap-2">
          {DELETE_REASONS.map((r) => (
            <button key={r.id} onClick={() => setCode(r.id)}
              className={cn('rounded-xl border px-3 py-3 text-[15px] font-semibold', code === r.id ? 'border-2 border-[#0B57D0] bg-[#EAF1FE] text-[#0B57D0]' : 'border-[#D0D5DD] bg-white')}>{r.label}</button>
          ))}
        </div>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className={inputCls}
          placeholder={code === 'other' ? 'Précisez (obligatoire)' : code === 'duplicate' ? 'Lequel est le bon produit ? (facultatif)' : 'Précision (facultatif)'} />
        {product.stock > 0 && (
          <p className="m-0 flex gap-2 rounded-xl bg-[#FFFAEB] p-3 text-[13px] text-[#93370D]"><AlertTriangle className="h-4 w-4 shrink-0" />Il reste {product.stock} en stock.</p>
        )}
        <p className="m-0 text-[13px] text-[#5B6472]">Le produit reste en vente tant que le patron n'a pas répondu.</p>
        <button className={cn(btnPrimary, 'bg-[#B42318]')} disabled={!ok || busy} onClick={send}>
          {busy && <Loader2 className="h-5 w-5 animate-spin" />}Envoyer la demande
        </button>
      </div>
    </Sheet>
  );
}
