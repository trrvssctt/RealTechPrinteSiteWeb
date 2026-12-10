import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle, Banknote, Building2, Camera, Check, CircleCheck, ClipboardList, FileText, Info, Loader2, Pencil, Printer, Receipt, Send,
  Smartphone, Truck, Wallet, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Pill, StatusPill } from '@/components/immo/ImmoUi';
import { Card, Field, Notice, PageHeader } from '@/components/achats/AchatsUi';
import { PhotoField } from '@/components/achats/Pickers';
import { dateFr, errMsg, fcfa, num, todayIso } from '@/lib/immo';
import {
  achatsGet, achatsSend, COMPANY_LABEL, CURRENCY_LABEL, inCurrency, openPoPdf, PAY_LABEL, PAY_METHODS, pct, PO_STATUS,
  REFUSE_REASONS, termsText, useIsAdmin, type PurchaseOrder, type SupplierPayMethod, type SupplierPayment,
} from '@/lib/achats';
import { cn } from '@/lib/utils';

const STEPS = [['BROUILLON', 'Brouillon'], ['VALIDE', 'Validé'], ['ENVOYE', 'Envoyé'], ['RECU', 'Reçu'], ['SOLDE', 'Soldé']] as const;
function stepIndex(po: PurchaseOrder) {
  switch (po.status) {
    case 'BROUILLON': return 0;
    case 'A_VALIDER': return 1;
    case 'ENVOYE': return 3;
    case 'PARTIEL': return 3;
    case 'RECU': return 4;
    case 'SOLDE': return 5;
    default: return -1;
  }
}

export default function BonDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const isAdmin = useIsAdmin();
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [dialog, setDialog] = useState<null | 'receive' | 'pay' | 'invoice' | 'cancel' | 'reject'>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { achatsGet<PurchaseOrder>(`/orders/${id}`).then(setPo).catch((e) => toast.error(errMsg(e))); }, [id]);
  useEffect(load, [load]);

  if (!po) return <Skeleton className="h-96 rounded-xl" />;

  const qtyTotal = po.lines.reduce((s, l) => s + l.quantity, 0);
  const qtyRec = po.lines.reduce((s, l) => s + l.qty_received, 0);
  const qtyRef = po.lines.reduce((s, l) => s + l.qty_refused, 0);
  const today = todayIso();
  const lateDays = ['ENVOYE', 'PARTIEL'].includes(po.status) && po.expected_date && po.expected_date < today
    ? Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${po.expected_date}T12:00:00Z`)) / 86400000) : 0;
  const payLate = ['PARTIEL', 'RECU'].includes(po.status) && po.due_date && po.due_date < today && po.due > 0.5;
  const fees = ['fees_transport', 'fees_customs', 'fees_forwarder', 'fees_other'].reduce((s, k) => s + Number(po[k as keyof PurchaseOrder] || 0), 0);
  const canReceive = ['ENVOYE', 'PARTIEL'].includes(po.status);
  const canPay = ['ENVOYE', 'PARTIEL', 'RECU'].includes(po.status) && po.remaining > 0.5;
  const canCancel = ['BROUILLON', 'A_VALIDER', 'ENVOYE'].includes(po.status) && qtyRec === 0;
  const step = stepIndex(po);

  const act = async (path: string, ok: string, body?: unknown) => {
    setBusy(true);
    try { setPo(await achatsSend<PurchaseOrder>('POST', `/orders/${po.id}/${path}`, body)); toast.success(ok); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  // Historique : création, validation, réceptions, paiements
  const events: { at: string; icon: ReactNode; tone: string; title: ReactNode; sub: ReactNode; extra?: ReactNode }[] = [];
  events.push({ at: po.created_at, icon: <ClipboardList className="h-4 w-4" />, tone: 'bg-gray-100 text-gray-600',
    title: 'Bon créé', sub: `${dateFr(po.created_at)} · ${fcfa(po.total_xof)} · par ${po.created_by_name || '—'}` });
  if (po.validated_at) {
    events.push({ at: po.validated_at, icon: <CircleCheck className="h-4 w-4" />, tone: 'bg-emerald-50 text-emerald-600',
      title: po.source !== 'BON' ? 'Réception directe' : Number(po.total_xof) < po.approval_threshold && po.validated_by_name === po.created_by_name ? 'Validé automatiquement (sous le seuil)' : 'Validé',
      sub: `${dateFr(po.validated_at)} · par ${po.validated_by_name || '—'}` });
  }
  po.receptions.forEach((r) => {
    const items = r.lines.filter((l) => l.qty_received > 0).map((l) => `${l.qty_received} × ${po.lines.find((x) => x.id === l.po_line_id)?.label || 'article'}`);
    const refused = r.lines.filter((l) => l.qty_refused > 0).map((l) => `${l.qty_refused} refusé(s) : ${l.refuse_reason}`);
    events.push({ at: r.created_at, icon: <Truck className="h-4 w-4" />, tone: 'bg-violet-50 text-violet-600',
      title: `Réception · ${items.join(', ') || 'aucun article accepté'}`,
      sub: `${dateFr(r.received_on)} · par ${r.received_by_name || '—'}${refused.length ? ` · ${refused.join(', ')}` : ''}`,
      extra: r.photo_url || r.delivery_note_ref ? (
        <a href={r.photo_url || undefined} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-3 rounded-lg border p-2 pr-4 text-sm no-underline hover:bg-gray-50">
          <span className="flex h-10 w-10 items-center justify-center rounded bg-gray-100"><Camera className="h-4 w-4 text-gray-500" /></span>
          <span><span className="block font-medium text-gray-900">Bon de livraison {r.delivery_note_ref || ''}</span>
            <span className="text-xs text-emerald-700">{r.photo_url ? 'Photo ajoutée' : 'Sans photo'}</span></span>
        </a>
      ) : undefined });
  });
  po.payments.forEach((p) => {
    events.push({ at: p.created_at, icon: <Wallet className="h-4 w-4" />, tone: p.status === 'ANNULE' ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600',
      title: <>Paiement · {fcfa(p.amount)} {p.status === 'ANNULE' && <Pill tone="red" className="ml-1">Annulé</Pill>}</>,
      sub: `${dateFr(p.paid_on)} · ${PAY_LABEL[p.method]}${p.reference ? ` · ${p.reference}` : ''} · par ${p.created_by_name || '—'}${p.cancel_reason ? ` · motif : ${p.cancel_reason}` : ''}`,
      extra: <PaymentActions p={p} isAdmin={!!isAdmin} onDone={load} /> });
  });
  if (po.supplier_invoice_ref) {
    events.push({ at: po.received_at || po.created_at, icon: <Receipt className="h-4 w-4" />, tone: 'bg-orange-50 text-orange-600',
      title: `Facture fournisseur · ${po.supplier_invoice_ref}`, sub: po.due_date ? `échéance ${dateFr(po.due_date)}` : 'sans échéance',
      extra: po.supplier_invoice_url ? <a href={po.supplier_invoice_url} target="_blank" rel="noreferrer" className="text-sm font-medium text-blue-700">Voir la photo</a> : undefined });
  }
  if (po.cancelled_at) events.push({ at: po.cancelled_at, icon: <X className="h-4 w-4" />, tone: 'bg-red-50 text-red-600', title: 'Bon annulé', sub: `${dateFr(po.cancelled_at)} · ${po.cancel_reason || ''}` });
  events.sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div>
      <PageHeader
        back={{ to: '/admin/achats', label: 'Achats' }}
        title={po.number}
        badges={<>
          <StatusPill map={PO_STATUS} value={po.status} />
          {lateDays > 0 && <Pill tone="red"><AlertTriangle className="h-3 w-3" />Livraison en retard · {lateDays} j</Pill>}
          {payLate && <Pill tone="red"><AlertTriangle className="h-3 w-3" />Paiement en retard</Pill>}
        </>}
        subtitle={<>
          <Link to={`/admin/fournisseurs/${po.supplier_id}`} className="font-medium text-gray-700">{po.supplier_name}</Link>
          {` · ${COMPANY_LABEL[po.company]} · créé le ${dateFr(po.created_at)} par ${po.created_by_name || '—'}`}
          {po.validated_by_name && po.status !== 'BROUILLON' && ` · validé par ${po.validated_by_name}`}
        </>}
        actions={<>
          <Button variant="outline" onClick={() => openPoPdf(po.id, po.number).catch((e) => toast.error(errMsg(e)))}><Printer className="mr-2 h-4 w-4" />PDF</Button>
          {po.status === 'BROUILLON' && <>
            <Button variant="outline" onClick={() => nav(`/admin/achats/${po.id}/modifier`)}><Pencil className="mr-2 h-4 w-4" />Modifier</Button>
            <Button onClick={() => act('submit', 'Bon envoyé')} disabled={busy}><Send className="mr-2 h-4 w-4" />Envoyer</Button>
          </>}
          {po.status === 'A_VALIDER' && isAdmin && <>
            <Button variant="outline" className="border-red-200 text-red-600" onClick={() => setDialog('reject')}><X className="mr-2 h-4 w-4" />Refuser</Button>
            <Button onClick={() => act('validate', 'Bon validé')} disabled={busy}><Check className="mr-2 h-4 w-4" />Valider le bon</Button>
          </>}
          {canCancel && <Button variant="outline" className="border-red-200 text-red-600" onClick={() => setDialog('cancel')}><X className="mr-2 h-4 w-4" />Annuler le bon</Button>}
          {['ENVOYE', 'PARTIEL', 'RECU', 'SOLDE'].includes(po.status) && <Button variant="outline" onClick={() => setDialog('invoice')}><FileText className="mr-2 h-4 w-4" />Facture fournisseur</Button>}
          {canPay && <Button variant="outline" onClick={() => setDialog('pay')}><Wallet className="mr-2 h-4 w-4" />Enregistrer un paiement</Button>}
          {canReceive && <Button onClick={() => setDialog('receive')}><Truck className="mr-2 h-4 w-4" />Réceptionner</Button>}
        </>}
      />

      {po.status === 'A_VALIDER' && !isAdmin && (
        <div className="mb-5"><Notice tone="orange" icon={<AlertTriangle className="h-4 w-4" />} title="En attente de la validation du patron">
          Le bon dépasse {fcfa(po.approval_threshold)}. Il ne peut être ni réceptionné ni payé avant validation.</Notice></div>
      )}
      {po.rejected_reason && po.status === 'BROUILLON' && (
        <div className="mb-5"><Notice tone="red" icon={<X className="h-4 w-4" />} title="Bon refusé par le patron">{po.rejected_reason}</Notice></div>
      )}

      {po.status !== 'ANNULE' && (
        <Card className="mb-5">
          <div className="flex items-center justify-center gap-2 overflow-x-auto">
            {STEPS.map(([k, label], i) => {
              const done = i < step || (i === 4 && po.status === 'SOLDE');
              const cur = i === step || (k === 'RECU' && po.status === 'PARTIEL');
              return (
                <div key={k} className="flex items-center gap-2">
                  {i > 0 && <div className={cn('h-0.5 w-8 sm:w-14', i <= step ? 'bg-emerald-600' : 'bg-gray-200')} />}
                  <div className="flex flex-col items-center gap-1">
                    <div className={cn('flex h-8 w-8 items-center justify-center rounded-full border text-sm font-semibold',
                      done && !cur ? 'border-emerald-600 bg-emerald-600 text-white' : cur ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 text-gray-500')}>
                      {done && !cur ? <Check className="h-4 w-4" /> : i + 1}
                    </div>
                    <span className={cn('text-xs', cur ? 'font-semibold text-gray-900' : 'text-gray-500')}>{label}</span>
                  </div>
                </div>
              );
            })}
          </div>
          {qtyTotal > 0 && step >= 3 && (
            <p className="mt-3 text-center text-sm text-gray-600">
              Reçu à {pct(qtyRec, qtyTotal)} % : {qtyRec} sur {qtyTotal}{qtyRef ? ` (${qtyRef} refusé(s))` : ''}.{po.status === 'PARTIEL' && ' Le bon reste en attente du reste.'}
            </p>
          )}
        </Card>
      )}

      <div className="mb-5 grid gap-5 xl:grid-cols-[1fr_380px]">
        <Card title="Lignes" right={<span className="text-sm text-gray-500">
          {po.currency !== 'XOF' ? `${CURRENCY_LABEL[po.currency]} · 1 = ${num(po.exchange_rate)} F CFA · ` : ''}
          {fees > 0 ? `frais d'approche ${fcfa(fees)}` : "aucun frais d'approche"}
        </span>}>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr>
                  <th className="p-3 font-medium">Article</th><th className="p-3 text-right font-medium">Commandé</th><th className="p-3 text-right font-medium">Reçu</th>
                  <th className="p-3 text-right font-medium">Reste</th><th className="p-3 text-right font-medium">Prix unitaire</th>
                  <th className="p-3 text-right font-medium">Coût de revient</th><th className="p-3 text-right font-medium">Montant</th>
                </tr>
              </thead>
              <tbody>
                {po.lines.map((l) => {
                  const left = l.quantity - l.qty_received;
                  return (
                    <tr key={l.id} className="border-t">
                      <td className="p-3">
                        <p className="font-medium text-gray-900">{l.label}</p>
                        <p className="text-xs text-gray-500">{[l.supplier_ref && `Réf. ${l.supplier_ref}`, !l.product_id && 'hors catalogue'].filter(Boolean).join(' · ')}</p>
                        {l.qty_refused > 0 && <Pill tone="red" className="mt-1">{l.qty_refused} refusé(s)</Pill>}
                      </td>
                      <td className="p-3 text-right tabular-nums">{l.quantity}</td>
                      <td className="p-3 text-right tabular-nums">{l.qty_received}</td>
                      <td className={cn('p-3 text-right font-semibold tabular-nums', left === 0 ? 'text-emerald-600' : 'text-violet-600')}>{left}</td>
                      <td className="p-3 text-right tabular-nums whitespace-nowrap">{inCurrency(l.unit_price, po.currency)}</td>
                      <td className="p-3 text-right tabular-nums whitespace-nowrap">{num(l.landed_unit_cost)}</td>
                      <td className="p-3 text-right font-semibold tabular-nums whitespace-nowrap">{num(l.quantity * Number(l.landed_unit_cost))}</td>
                    </tr>
                  );
                })}
                <tr className="border-t bg-gray-50 font-semibold">
                  <td className="p-3">Total</td><td className="p-3 text-right">{qtyTotal}</td><td className="p-3 text-right">{qtyRec}</td>
                  <td className="p-3 text-right">{qtyTotal - qtyRec}</td><td /><td /><td className="p-3 text-right tabular-nums whitespace-nowrap">{fcfa(po.total_xof)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {po.notes && <p className="mt-3 whitespace-pre-line text-sm text-gray-600"><span className="font-medium text-gray-800">Notes : </span>{po.notes}</p>}
        </Card>

        <Card title="Paiement">
          <dl className="space-y-2.5 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-gray-500">Conditions</dt><dd className="text-right">{termsText(po)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-gray-500">Facture fournisseur</dt>
              <dd className="text-right">{po.supplier_invoice_ref || <button className="text-blue-700" onClick={() => setDialog('invoice')}>Ajouter</button>}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-gray-500">Échéance</dt>
              <dd className={cn('text-right', payLate && 'font-medium text-red-600')}>{po.due_date ? dateFr(po.due_date) : '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-gray-500">Payé</dt><dd className="tabular-nums">{fcfa(po.amount_paid)}</dd></div>
            {['PARTIEL', 'RECU'].includes(po.status) && (
              <div className="flex justify-between gap-3"><dt className="text-gray-500">Dû sur ce qui est reçu</dt><dd className="tabular-nums">{fcfa(po.due)}</dd></div>
            )}
            <div className="flex items-baseline justify-between gap-3 border-t pt-3">
              <dt className="font-semibold">Reste à payer</dt>
              <dd className={cn('text-2xl font-bold tabular-nums', po.remaining > 0.5 && po.status !== 'ANNULE' ? 'text-red-600' : 'text-emerald-700')}>{fcfa(po.remaining)}</dd>
            </div>
          </dl>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-200">
            <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct(po.amount_paid, Number(po.total_xof))}%` }} />
          </div>
          {canPay && <Button className="mt-4 w-full" onClick={() => setDialog('pay')}><Wallet className="mr-2 h-4 w-4" />Enregistrer un paiement</Button>}
        </Card>
      </div>

      <Card title="Historique des réceptions et des paiements">
        <ol className="divide-y">
          {events.map((e, i) => (
            <li key={i} className="flex gap-3 py-3">
              <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', e.tone)}>{e.icon}</div>
              <div className="min-w-0">
                <p className="font-medium text-gray-900">{e.title}</p>
                <p className="text-sm text-gray-500">{e.sub}</p>
                {e.extra}
              </div>
            </li>
          ))}
        </ol>
      </Card>

      {dialog === 'receive' && <ReceptionDialog po={po} onClose={() => setDialog(null)} onDone={(p) => { setPo(p); setDialog(null); }} />}
      {dialog === 'pay' && <PaymentDialog po={po} onClose={() => setDialog(null)} onDone={(p) => { setPo(p); setDialog(null); }} />}
      {dialog === 'invoice' && <InvoiceDialog po={po} onClose={() => setDialog(null)} onDone={(p) => { setPo(p); setDialog(null); }} />}
      {(dialog === 'cancel' || dialog === 'reject') && (
        <ReasonDialog
          title={dialog === 'cancel' ? `Annuler ${po.number}` : `Refuser ${po.number}`}
          text={dialog === 'cancel' ? "Le bon reste dans l'historique avec son motif. Rien n'entre en stock." : "Le bon revient en brouillon chez la personne qui l'a préparé, avec votre motif."}
          confirm={dialog === 'cancel' ? 'Annuler le bon' : 'Refuser le bon'}
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => { await act(dialog, dialog === 'cancel' ? 'Bon annulé' : 'Bon refusé', { reason }); setDialog(null); }}
        />
      )}
    </div>
  );
}

function PaymentActions({ p, isAdmin, onDone }: { p: SupplierPayment; isAdmin: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  if (!isAdmin || p.status !== 'ACTIF') return p.receipt_url ? <a href={p.receipt_url} target="_blank" rel="noreferrer" className="text-sm font-medium text-blue-700">Voir le reçu</a> : null;
  return (
    <div className="mt-1 flex gap-3 text-sm">
      {p.receipt_url && <a href={p.receipt_url} target="_blank" rel="noreferrer" className="font-medium text-blue-700">Voir le reçu</a>}
      <button className="font-medium text-red-600" onClick={() => setOpen(true)}>Annuler ce paiement</button>
      {open && (
        <ReasonDialog title={`Annuler le paiement de ${fcfa(p.amount)}`} text="La dépense liée est annulée aussi. Le paiement reste visible, barré, avec son motif."
          confirm="Annuler le paiement" onClose={() => setOpen(false)}
          onConfirm={async (reason) => {
            try { await achatsSend('POST', `/payments/${p.id}/cancel`, { reason }); toast.success('Paiement annulé'); setOpen(false); onDone(); } catch (e) { toast.error(errMsg(e)); }
          }} />
      )}
    </div>
  );
}

function ReasonDialog({ title, text, confirm, onClose, onConfirm }: {
  title: string; text: string; confirm: string; onClose: () => void; onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <p className="text-sm text-gray-600">{text}</p>
        <Field label="Motif *"><Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Retour</Button>
          <Button variant="destructive" disabled={busy || !reason.trim()} onClick={async () => { setBusy(true); try { await onConfirm(reason.trim()); } finally { setBusy(false); } }}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// W7 · Réception
function ReceptionDialog({ po, onClose, onDone }: { po: PurchaseOrder; onClose: () => void; onDone: (p: PurchaseOrder) => void }) {
  const [rows, setRows] = useState(() => po.lines.map((l) => ({ id: l.id, received: String(l.quantity - l.qty_received), refused: '0', reason: '' })));
  const [date, setDate] = useState(todayIso());
  const [by, setBy] = useState('');
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [noteRef, setNoteRef] = useState('');
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { achatsGet<{ id: string; name: string }[]>('/staff').then(setStaff).catch(() => {}); }, []);

  const leftTotal = po.lines.reduce((s, l) => s + l.quantity - l.qty_received, 0);
  const set = (id: string, patch: Partial<(typeof rows)[number]>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const after = po.lines.map((l) => {
    const r = rows.find((x) => x.id === l.id)!;
    return { l, rec: Math.max(0, Math.floor(Number(r.received) || 0)), ref: Math.max(0, Math.floor(Number(r.refused) || 0)), reason: r.reason };
  });
  const stillLeft = after.reduce((s, a) => s + a.l.quantity - a.l.qty_received - a.rec, 0);

  const submit = async () => {
    for (const a of after) {
      const left = a.l.quantity - a.l.qty_received;
      if (a.rec > left) return toast.error(`${a.l.label} : ${a.rec} reçus pour ${left} attendus`);
      if (a.ref > 0 && !a.reason) return toast.error(`${a.l.label} : choisissez le motif du refus`);
    }
    if (!after.some((a) => a.rec > 0 || a.ref > 0)) return toast.error('Indiquez au moins une quantité reçue ou refusée');
    setBusy(true);
    try {
      const p = await achatsSend<PurchaseOrder>('POST', `/orders/${po.id}/receptions`, {
        received_on: date, received_by: by || undefined, delivery_note_ref: noteRef, photo_url: photo,
        lines: after.filter((a) => a.rec > 0 || a.ref > 0).map((a) => ({ po_line_id: a.l.id, qty_received: a.rec, qty_refused: a.ref, refuse_reason: a.reason })),
      });
      toast.success(p.status === 'PARTIEL' ? 'Réception enregistrée : le bon reste partiellement reçu' : 'Réception complète : le stock est à jour');
      onDone(p);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Réceptionner {po.number}</DialogTitle>
          <p className="text-sm text-gray-500">{po.supplier_name} · reste attendu : {leftTotal}</p>
        </DialogHeader>
        <p className="text-sm text-gray-600">Le champ « Reçu » est prérempli avec le reste attendu. Les quantités refusées n'entrent pas en stock et restent visibles sur le bon.</p>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500">
              <tr><th className="p-3 font-medium">Article</th><th className="p-3 text-right font-medium">Attendu</th><th className="p-3 text-right font-medium">Reçu</th>
                <th className="p-3 text-right font-medium">Refusé</th><th className="p-3 font-medium">Motif du refus</th></tr>
            </thead>
            <tbody>
              {after.map(({ l, ref }) => {
                const left = l.quantity - l.qty_received;
                const r = rows.find((x) => x.id === l.id)!;
                return (
                  <tr key={l.id} className={cn('border-t', left === 0 && 'text-gray-400')}>
                    <td className="p-3"><p className={cn('font-medium', left ? 'text-gray-900' : '')}>{l.label}</p>
                      <p className="text-xs">{left === 0 ? 'Déjà reçu en totalité' : [l.supplier_ref && `Réf. ${l.supplier_ref}`, !l.product_id && "hors catalogue : n'entre pas en stock"].filter(Boolean).join(' · ')}</p></td>
                    <td className="p-3 text-right tabular-nums">{left}</td>
                    <td className="p-3">{left ? <Input type="number" min={0} max={left} value={r.received} onChange={(e) => set(l.id, { received: e.target.value })} className="ml-auto h-9 w-20 text-right" /> : <span className="block text-right">—</span>}</td>
                    <td className="p-3">{left ? <Input type="number" min={0} value={r.refused} onChange={(e) => set(l.id, { refused: e.target.value })} className="ml-auto h-9 w-20 text-right" /> : <span className="block text-right">—</span>}</td>
                    <td className="p-3">{left && ref > 0 ? (
                      <Select value={r.reason} onValueChange={(v) => set(l.id, { reason: v })}>
                        <SelectTrigger className="h-9 w-[190px]"><SelectValue placeholder="Choisir…" /></SelectTrigger>
                        <SelectContent>{REFUSE_REASONS.map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent>
                      </Select>
                    ) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date de réception"><Input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Réceptionné par">
            <Select value={by} onValueChange={setBy}>
              <SelectTrigger><SelectValue placeholder="Moi" /></SelectTrigger>
              <SelectContent>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="N° du bon de livraison"><Input value={noteRef} onChange={(e) => setNoteRef(e.target.value)} placeholder="BL-…" /></Field>
          <PhotoField label="Photo du bon de livraison" url={photo} setUrl={setPhoto} />
        </div>
        <div>
          <p className="mb-2 font-semibold text-gray-900">Aperçu avant validation</p>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr><th className="p-3 font-medium">Produit</th><th className="p-3 text-right font-medium">Stock avant</th><th className="p-3 text-right font-medium">Stock après</th><th className="p-3 text-right font-medium">Coût de revient du lot</th></tr>
              </thead>
              <tbody>
                {after.filter((a) => a.rec > 0 && a.l.product_id).map(({ l, rec }) => (
                  <tr key={l.id} className="border-t">
                    <td className="p-3">{l.label}</td>
                    <td className="p-3 text-right tabular-nums">{l.product_stock ?? '—'}</td>
                    <td className="p-3 text-right font-semibold tabular-nums text-emerald-700">{l.product_stock != null ? Number(l.product_stock) + rec : `+${rec}`}</td>
                    <td className="p-3 text-right font-semibold tabular-nums">{num(l.landed_unit_cost)}</td>
                  </tr>
                ))}
                {!after.some((a) => a.rec > 0 && a.l.product_id) && <tr><td colSpan={4} className="p-3 text-center text-gray-500">Aucune entrée en stock</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <Notice icon={<Info className="h-4 w-4" />} title={stillLeft > 0 ? 'Après validation, le bon reste « Partiellement reçu »' : 'Après validation, le bon passe à « Reçu »'}>
          {stillLeft > 0 ? `${stillLeft} article(s) restent attendus, jusqu'au remplacement ou à un avoir.` : 'Le solde dû au fournisseur devient exigible selon ses conditions de paiement.'}
        </Notice>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button onClick={submit} disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Valider la réception</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// W8 · Paiement fournisseur
const METHOD_ICON: Record<SupplierPayMethod, ReactNode> = {
  cash: <Banknote className="h-5 w-5 text-emerald-600" />, wave: <Smartphone className="h-5 w-5 text-sky-600" />,
  orange_money: <Smartphone className="h-5 w-5 text-orange-600" />, transfer: <Building2 className="h-5 w-5 text-blue-600" />,
  cheque: <Pencil className="h-5 w-5 text-violet-600" />,
};
function PaymentDialog({ po, onClose, onDone }: { po: PurchaseOrder; onClose: () => void; onDone: (p: PurchaseOrder) => void }) {
  const suggested = po.due > 0.5 ? po.due : po.remaining;
  const [amount, setAmount] = useState(String(Math.round(suggested)));
  const [method, setMethod] = useState<SupplierPayMethod | ''>('');
  const [date, setDate] = useState(todayIso());
  const [ref, setRef] = useState('');
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const value = Number(amount) || 0;

  const submit = async () => {
    if (!(value > 0)) return toast.error('Montant invalide');
    if (value > po.remaining + 0.5) return toast.error(`Le paiement dépasse le reste à payer (${fcfa(po.remaining)})`);
    if (!method) return toast.error('Choisissez le moyen de paiement');
    setBusy(true);
    try {
      const r = await achatsSend<PurchaseOrder>('POST', `/orders/${po.id}/payments`, { amount: value, method, paid_on: date, reference: ref, receipt_url: photo });
      toast.success(`Paiement de ${fcfa(value)} enregistré`);
      onDone(r);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Enregistrer un paiement</DialogTitle>
          <p className="text-sm text-gray-500">{po.supplier_name} · {po.number} · reste à payer : {fcfa(po.remaining)}</p>
        </DialogHeader>
        <Field label="Montant (F CFA)" hint={po.status === 'ENVOYE' ? "Acompte avant réception : il sera déduit du solde." : 'Ne peut pas dépasser le reste à payer du bon.'}>
          <Input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <div className="space-y-1">
          <p className="text-xs text-gray-600">Moyen de paiement</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {PAY_METHODS.map((m) => (
              <button key={m.value} type="button" onClick={() => setMethod(m.value)}
                className={cn('flex flex-col items-start gap-2 rounded-xl border p-3 text-left text-sm font-medium', method === m.value ? 'border-blue-600 ring-2 ring-blue-100' : 'hover:bg-gray-50')}>
                {METHOD_ICON[m.value]}{m.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date"><Input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Référence"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="N° de transaction, de chèque…" /></Field>
        </div>
        <PhotoField label="Photo du reçu" url={photo} setUrl={setPhoto} />
        <Notice icon={<Info className="h-4 w-4" />} title="Crée la dépense « Achats de marchandises »">Elle apparaîtra dans Dépenses, déjà validée, avec le numéro du bon.</Notice>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button onClick={submit} disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Enregistrer {value > 0 ? fcfa(value) : ''}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InvoiceDialog({ po, onClose, onDone }: { po: PurchaseOrder; onClose: () => void; onDone: (p: PurchaseOrder) => void }) {
  const [ref, setRef] = useState(po.supplier_invoice_ref || '');
  const [due, setDue] = useState(po.due_date || '');
  const [photo, setPhoto] = useState(po.supplier_invoice_url || '');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Facture du fournisseur</DialogTitle></DialogHeader>
        <Field label="N° de facture"><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
        <Field label="Échéance de paiement" hint="Sans date, l'échéance suit les conditions du fournisseur à la réception."><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <PhotoField label="Photo de la facture" url={photo} setUrl={setPhoto} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button disabled={busy} onClick={async () => {
            setBusy(true);
            try { onDone(await achatsSend<PurchaseOrder>('PUT', `/orders/${po.id}/invoice`, { supplier_invoice_ref: ref, supplier_invoice_url: photo, due_date: due || null })); toast.success('Facture enregistrée'); }
            catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
          }}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
