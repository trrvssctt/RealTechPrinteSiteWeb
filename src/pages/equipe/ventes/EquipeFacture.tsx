// E13 · Facture (définitive / acompte) et proforma : aperçu lisible, PDF, WhatsApp
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Download, Info, Loader2, MessageCircle, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { COMPANY, type Invoice } from '@/lib/invoiceTemplate';
import { F, aSend, fmtPhone, orderRef, payName } from '@/lib/equipe';
import { downloadInvoice, fetchInvoiceFull, shareInvoice } from '@/lib/equipeShare';
import { ETopBar } from '../EquipeLayout';
import { BottomBar, Pill, btnGreen, btnOutline, btnPrimary } from './ui';
import { Spinner } from './EquipeVentes';

const dateShort = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Dakar' });

export default function EquipeFacture() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const [inv, setInv] = useState<Invoice | null>(null);
  const [busy, setBusy] = useState<'pdf' | 'wa' | 'convert' | null>(null);
  useEffect(() => { fetchInvoiceFull(id).then(setInv).catch((e) => toast.error(errMsg(e))); }, [id]);

  if (!inv) return <><ETopBar title="Facture" /><Spinner /></>;
  const proforma = inv.invoice_type === 'proforma';
  const cancelled = inv.status === 'cancelled';
  const total = Number(inv.total_amount);
  const paid = Number(inv.order_state?.amount_paid ?? inv.acompte_amount ?? 0);
  const rest = Math.max(0, total - paid);
  const payments = inv.order_state?.payments || [];

  const run = async (k: 'pdf' | 'wa', fn: () => Promise<unknown>) => {
    setBusy(k);
    try { await fn(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };
  // Proforma → commande : le stock est vérifié à ce moment-là
  const convert = async () => {
    setBusy('convert');
    try {
      const order = await aSend<{ id: string }>('POST', '/orders', {
        proforma_id: inv.id, sale_type: 'order', client_id: inv.client_id || undefined,
        customer_name: inv.client?.name || undefined, customer_phone: inv.client?.phone || undefined,
        discount: Number(inv.discount) || 0,
        items: inv.items.map((it) => (it.product_id ? { product_id: it.product_id, quantity: it.quantity, unit_price: it.unit_price }
          : it.service_id ? { service_id: it.service_id, quantity: it.quantity, unit_price: it.unit_price }
            : { product_name: it.name, quantity: it.quantity, unit_price: it.unit_price, purchase_price: it.purchase_price })),
      });
      toast.success('Commande créée : encaissez ou livrez maintenant');
      nav(`/equipe/ventes/commande/${order.id}`, { replace: true });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const title = proforma ? 'PROFORMA' : 'FACTURE';
  return (
    <div className="pb-32">
      <ETopBar title={`${proforma ? 'Proforma' : 'Facture'} ${inv.invoice_number}`} />
      <div className="flex flex-col gap-3">
        {proforma && inv.status === 'issued' && (
          <div className="flex gap-3 rounded-2xl border border-[#C7D7FE] bg-[#F5F8FF] p-4 text-[14px] text-[#1E3A8A]">
            <Info className="mt-0.5 h-5 w-5 shrink-0" />
            <div><p className="m-0 font-semibold">Proforma : rien n'est vendu</p><p className="m-0">Le stock ne bouge pas. Transformez-la en commande quand le client confirme.</p></div>
          </div>
        )}
        {proforma && inv.status === 'converted' && inv.converted_order_id && (
          <button onClick={() => nav(`/equipe/ventes/commande/${inv.converted_order_id}`)} className="rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-left text-[14px] text-[#166534]">
            <span className="block font-semibold">Transformée en commande {orderRef(inv.converted_order_id)}</span>Voir la commande
          </button>
        )}
        {cancelled && <div className="rounded-2xl border border-[#E4E7EC] bg-[#F2F4F7] p-4 text-[14px] font-semibold text-[#344054]">Facture annulée (numéro conservé)</div>}
        {!proforma && !cancelled && (
          <div className="flex items-center justify-between rounded-2xl bg-white px-4 py-3">
            <span className="text-[15px] text-[#5B6472]">Type de facture</span>
            <Pill tone={inv.invoice_type === 'definitive' ? 'green' : 'orange'}>{inv.invoice_type === 'definitive' ? 'Définitive' : 'Acompte'}</Pill>
          </div>
        )}

        {/* Aperçu A4 simplifié, lisible sur téléphone */}
        <div className={cn('rounded-xl bg-white p-4 shadow-[0_4px_16px_rgba(16,24,40,0.10)]', cancelled && 'opacity-60')}>
          <div className="flex items-start justify-between gap-3">
            <img src={COMPANY.logoUrl} alt="RealTech" className="h-10 w-auto" />
            <div className="text-right">
              <p className={cn('m-0 text-[15px] font-extrabold', proforma ? 'text-[#6D28D9]' : 'text-[#0B57D0]')}>{title}</p>
              <p className="m-0 text-[11px] text-[#5B6472]">{inv.invoice_number}</p>
              <p className="m-0 text-[11px] text-[#5B6472]">{dateShort(inv.issued_at)}</p>
            </div>
          </div>
          <p className="m-0 mt-4 text-[11px] text-[#5B6472]">Client</p>
          <p className="m-0 text-[14px] font-bold">{inv.client?.name || 'Client'}</p>
          <p className="m-0 text-[11px] text-[#5B6472]">{[fmtPhone(inv.client?.phone), inv.client?.address].filter(Boolean).join(' · ')}</p>
          <div className="mt-3 grid grid-cols-[1fr_32px_88px] border-b border-[#E4E7EC] pb-1.5 text-[10px] font-bold uppercase text-[#5B6472]">
            <span>Article</span><span className="text-center">Qté</span><span className="text-right">Montant</span>
          </div>
          {inv.items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1fr_32px_88px] border-b border-[#F2F4F7] py-2 text-[12px]">
              <span className="pr-2">{it.name}</span><span className="text-center">{it.quantity}</span><span className="text-right font-semibold">{F(it.total)}</span>
            </div>
          ))}
          <div className="mt-2 border-t-2 border-[#101828] pt-2 text-[13px]">
            {Number(inv.discount) > 0 && <Line k="Remise" v={`− ${F(inv.discount)}`} />}
            <Line k="Total" v={F(total)} strong />
            {!proforma && payments.map((p, i) => <Line key={i} k={`Payé (${payName(p.method) || 'versement'}, ${new Date(p.paid_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })})`} v={F(p.amount)} small />)}
            {!proforma && !payments.length && paid > 0 && <Line k="Payé" v={F(paid)} small />}
            {!proforma && <Line k="Reste à payer" v={F(rest)} cls={rest > 0 ? 'text-[#C2410C]' : 'text-[#15803D]'} />}
            {proforma && <p className="m-0 mt-1 text-[11px] text-[#5B6472]">Proforma valable 15 jours. Ce document n'est pas une facture.</p>}
          </div>
          <p className="m-0 mt-3 border-t border-[#F2F4F7] pt-2 text-center text-[10px] text-[#5B6472]">{COMPANY.name} · {COMPANY.addressLines.join(', ')} · {COMPANY.phone}</p>
        </div>
        {inv.created_by_name && <p className="m-0 text-center text-[13px] text-[#5B6472]">Émise par {inv.created_by_name}</p>}
      </div>

      <BottomBar className="flex-col">
        {proforma && inv.status === 'issued' && (
          <button className={cn(btnPrimary, 'flex-none')} disabled={!!busy} onClick={convert}>
            {busy === 'convert' ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShoppingCart className="h-5 w-5" />}Transformer en commande
          </button>
        )}
        <div className="flex gap-2.5">
          <button className={cn(btnOutline, 'flex-[0_0_32%]')} disabled={!!busy} onClick={() => run('pdf', () => downloadInvoice(inv))}>
            {busy === 'pdf' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}PDF
          </button>
          <button className={btnGreen} disabled={!!busy || cancelled} onClick={() => run('wa', async () => {
            if ((await shareInvoice(inv)) === 'downloaded') toast.success('PDF téléchargé : joignez-le dans WhatsApp');
          })}>
            {busy === 'wa' ? <Loader2 className="h-5 w-5 animate-spin" /> : <MessageCircle className="h-5 w-5" />}WhatsApp
          </button>
        </div>
      </BottomBar>
    </div>
  );
}

function Line({ k, v, strong, small, cls }: { k: string; v: string; strong?: boolean; small?: boolean; cls?: string }) {
  return (
    <div className={cn('flex justify-between py-0.5', small && 'text-[12px] text-[#5B6472]')}>
      <span className={strong ? 'font-bold' : ''}>{k}</span><span className={cn(strong && 'font-bold', cls)}>{v}</span>
    </div>
  );
}
