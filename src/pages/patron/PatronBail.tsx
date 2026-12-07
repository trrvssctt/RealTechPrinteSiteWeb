import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, FileDown, MessageCircle, Phone, Send, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  CHARGE_STATUS, dateFr, errMsg, fcfa, immoGet, immoSend, INST_STATUS, LEASE_STATUS, METHOD_LABELS, openImmoPdf, remaining,
  type Installment, type LeaseDetail,
} from '@/lib/immo';
import { StatusPill } from '@/components/immo/ImmoUi';
import EncaisserDialog from '@/components/immo/EncaisserDialog';
import RelanceDialog from '@/components/immo/RelanceDialog';
import { Card, Muted } from './PatronLayout';
import { Spinner } from './PatronImmo';

const pdf = (path: string) => openImmoPdf(path).catch((e) => toast.error(errMsg(e)));
const waLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '').replace(/^(?!221)(\d{9})$/, '221$1')}`;

export default function PatronBail() {
  const { id } = useParams();
  const [lease, setLease] = useState<LeaseDetail | null>(null);
  const [paying, setPaying] = useState(false);
  const [remind, setRemind] = useState<Installment | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(() => {
    immoGet<LeaseDetail>(`/leases/${id}`).then(setLease).catch((e) => toast.error(errMsg(e)));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const sendInvoice = async (i: Installment) => {
    try {
      await immoSend('POST', `/installments/${i.id}/send`);
      toast.success('Facture envoyée sur WhatsApp');
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (!lease) return <Spinner />;
  const open = lease.installments.filter((i) => !['PAYEE', 'ANNULEE'].includes(i.status));
  const late = open.filter((i) => i.status === 'EN_RETARD');
  const due = late.reduce((s, i) => s + remaining(i), 0);
  // Par défaut : la dernière échéance réglée, puis les impayées et les suivantes
  const active = lease.installments.filter((i) => i.status !== 'ANNULEE');
  const firstOpen = active.findIndex((i) => i.status !== 'PAYEE');
  const from = firstOpen < 0 ? Math.max(0, active.length - 6) : Math.max(0, firstOpen - 1);
  const visible = showAll ? lease.installments : active.slice(from, from + 6);

  return (
    <div className="flex flex-col gap-3">
      <Link to="/patron/immobilier" className="inline-flex items-center gap-1 text-sm font-semibold text-[#0B57D0] no-underline"><ArrowLeft className="h-4 w-4" /> Immobilier</Link>

      <Card>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="m-0 text-lg font-bold">{lease.tenant.full_name}</h1>
            <Muted>{lease.tenant.phone} · lot {lease.unit.reference}, {lease.property.name}</Muted>
          </div>
          <StatusPill map={LEASE_STATUS} value={lease.status} />
        </div>
        <div className="flex gap-2">
          <a href={`tel:${lease.tenant.phone.replace(/\s/g, '')}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] py-2 text-sm font-semibold text-[#475467] no-underline"><Phone className="h-4 w-4" /> Appeler</a>
          <a href={waLink(lease.tenant.phone)} target="_blank" rel="noreferrer" className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] py-2 text-sm font-semibold text-[#15803D] no-underline"><MessageCircle className="h-4 w-4" /> WhatsApp</a>
        </div>
      </Card>

      <Card className={due > 0 ? 'border-[#FECDCA] bg-[#FFFBFA]' : ''}>
        <Muted>Solde dû</Muted>
        <span className={cn('text-[26px] font-bold', due > 0 ? 'text-[#B42318]' : 'text-[#15803D]')}>{due > 0 ? fcfa(due) : 'À jour'}</span>
        {late[0] && <Muted>{late.map((i) => i.label).join(', ')} · en retard depuis le {dateFr(late[0].due_date)}</Muted>}
        {!late[0] && open[0] && <Muted>Prochaine échéance : {open[0].label}, {fcfa(remaining(open[0]))} avant le {dateFr(open[0].due_date)}</Muted>}
        <div className="flex gap-2">
          {late[0] && <button onClick={() => setRemind(late[0])} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] py-2.5 text-sm font-semibold text-[#0B57D0]"><Send className="h-4 w-4" /> Relancer</button>}
          {open.length > 0 && <button onClick={() => setPaying(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0B57D0] py-2.5 text-sm font-semibold text-white"><Wallet className="h-4 w-4" /> Encaisser</button>}
        </div>
      </Card>

      <Card>
        <h2 className="m-0 text-sm font-semibold">Bail {lease.reference}</h2>
        <Row k="Loyer" v={`${fcfa(lease.rent_amount)} / ${lease.frequency === 'TRIMESTRIEL' ? 'trimestre' : 'mois'}`} />
        {Number(lease.charges_amount) > 0 && <Row k="Charges" v={fcfa(lease.charges_amount)} />}
        <Row k="Période" v={`${dateFr(lease.start_date)} → ${dateFr(lease.end_date)}`} />
        <Row k="Paiement" v={`le ${lease.payment_day} de chaque mois`} />
        <Row k="Caution" v={fcfa(lease.deposit_amount)} />
        <Row k="Renouvellement" v={lease.tacit_renewal ? 'tacite' : 'non'} />
        {lease.exit_date && <Row k="Sortie prévue" v={dateFr(lease.exit_date)} />}
      </Card>

      <Card className="gap-0 p-0">
        <div className="flex items-center justify-between p-4 pb-2">
          <h2 className="m-0 text-sm font-semibold">Échéancier</h2>
          <button onClick={() => setShowAll((x) => !x)} className="text-xs font-semibold text-[#0B57D0]">{showAll ? 'Réduire' : 'Tout voir'}</button>
        </div>
        {visible.map((i) => (
          <div key={i.id} className="flex items-center gap-2 border-t border-[#F2F4F7] px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-sm font-medium">{i.label}</p>
              <Muted>
                {dateFr(i.due_date, { day: 'numeric', month: 'short' })} · {fcfa(i.amount_due)}
                {i.invoice_number ? ` · ${i.invoice_number}${i.invoice_sent_at ? ' ✓' : ''}` : ''}
              </Muted>
            </div>
            <StatusPill map={INST_STATUS} value={i.status} />
            {i.invoice_number && (
              <>
                <button aria-label="Voir la facture" onClick={() => pdf(`/installments/${i.id}/invoice.pdf`)} className="p-1.5 text-[#475467]"><FileDown className="h-4 w-4" /></button>
                {!['PAYEE', 'ANNULEE'].includes(i.status) && (
                  <button aria-label="Envoyer la facture sur WhatsApp" onClick={() => sendInvoice(i)} className="p-1.5 text-[#15803D]"><Send className="h-4 w-4" /></button>
                )}
              </>
            )}
          </div>
        ))}
      </Card>

      <Card className="gap-0 p-0">
        <h2 className="m-0 p-4 pb-2 text-sm font-semibold">Paiements et reçus</h2>
        {lease.payments.length === 0 && <p className="px-4 pb-4 text-sm text-[#5B6472]">Aucun paiement enregistré.</p>}
        {lease.payments.map((p) => (
          <button key={p.id} onClick={() => pdf(`/payments/${p.id}/receipt.pdf`)} className="flex w-full items-center gap-2 border-t border-[#F2F4F7] px-4 py-2.5 text-left">
            <div className="min-w-0 flex-1">
              <p className={cn('m-0 text-sm font-medium', p.cancelled_at && 'line-through text-[#98A2B3]')}>{p.receipt_number} · {fcfa(p.amount)}</p>
              <Muted>
                {dateFr(p.paid_at)} · {METHOD_LABELS[p.method]}
                {p.cancelled_at ? ' · annulé' : p.receipt_sent_at ? ' · reçu envoyé ✓' : ' · reçu non envoyé'}
              </Muted>
            </div>
            <FileDown className="h-4 w-4 text-[#98A2B3]" />
          </button>
        ))}
      </Card>

      {(lease.charges?.length || 0) > 0 && (
        <Card className="gap-0 p-0">
          <h2 className="m-0 p-4 pb-2 text-sm font-semibold">Eau et électricité</h2>
          {lease.charges!.map((c) => (
            <Link key={c.id} to={`/patron/immobilier/charges/${c.bill_id}`} className="flex items-center gap-2 border-t border-[#F2F4F7] px-4 py-2.5 text-[#101828] no-underline">
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-sm font-medium first-letter:uppercase">{c.label}</p>
                <Muted>{c.invoice_number} · {c.persons} pers. · {fcfa(c.amount)}</Muted>
              </div>
              <StatusPill map={CHARGE_STATUS} value={c.status} />
            </Link>
          ))}
        </Card>
      )}

      <EncaisserDialog leaseId={paying ? lease.id : null} open={paying} onOpenChange={setPaying} onDone={load} />
      <RelanceDialog installmentId={remind?.id || null} tenantName={lease.tenant.full_name} open={!!remind} onOpenChange={(o) => !o && setRemind(null)} onDone={load} />
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-3 text-sm"><span className="text-[#5B6472]">{k}</span><span className="text-right font-medium">{v}</span></div>;
}
