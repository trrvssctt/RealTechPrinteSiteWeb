import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, FileDown, Loader2, Send } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import {
  dateFr, fcfa, immoGet, immoSend, INST_STATUS, METHOD_LABELS, openImmoPdf, remaining,
  type Installment, type LeaseDetail, type PayMethod, type Payment,
  errMsg,
} from '@/lib/immo';
import { StatusPill } from './ImmoUi';

const MAIN_METHODS: PayMethod[] = ['CASH', 'WAVE', 'ORANGE_MONEY', 'TRANSFER'];

type Result = { payment: Payment; receipt: { ok: boolean; error?: string; skipped?: boolean } };

/**
 * Encaisser un loyer (maquettes « Encaisser un loyer » et « Loyer encaissé ») :
 * échéance(s) → montant (partiel possible) → mode → succès + reçu WhatsApp.
 */
export default function EncaisserDialog({ leaseId, open, onOpenChange, onDone }: {
  leaseId: string | null; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void;
}) {
  const [lease, setLease] = useState<LeaseDetail | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PayMethod>('CASH');
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (!open || !leaseId) return;
    setLease(null); setResult(null); setReference(''); setNotes(''); setMethod('CASH'); setPaidAt('');
    immoGet<LeaseDetail>(`/leases/${leaseId}`)
      .then((l) => {
        setLease(l);
        // Par défaut : les échéances en retard, sinon la prochaine
        const open_ = l.installments.filter((i) => !['PAYEE', 'ANNULEE'].includes(i.status));
        const late = open_.filter((i) => i.status === 'EN_RETARD');
        const pre = (late.length ? late : open_.slice(0, 1)).map((i) => i.id);
        setSelected(pre);
        setAmount(String(open_.filter((i) => pre.includes(i.id)).reduce((s, i) => s + remaining(i), 0) || ''));
      })
      .catch((e) => toast.error(errMsg(e)));
  }, [open, leaseId]);

  const openInst = useMemo(
    () => (lease?.installments || []).filter((i) => !['PAYEE', 'ANNULEE'].includes(i.status)).slice(0, 4),
    [lease],
  );
  const due = openInst.filter((i) => selected.includes(i.id)).reduce((s, i) => s + remaining(i), 0);
  const value = Math.round(Number(amount) || 0);

  const toggle = (i: Installment) => {
    const next = selected.includes(i.id) ? selected.filter((x) => x !== i.id) : [...selected, i.id];
    setSelected(next);
    setAmount(String(openInst.filter((x) => next.includes(x.id)).reduce((s, x) => s + remaining(x), 0) || ''));
  };

  const submit = async () => {
    if (!lease) return;
    if (!selected.length) return toast.error('Choisissez au moins une échéance');
    if (!(value > 0)) return toast.error('Montant invalide');
    if (value > due) return toast.error(`Le montant dépasse le reste dû (${fcfa(due)})`);
    setBusy(true);
    try {
      const r = await immoSend<Result>('POST', '/payments', {
        lease_id: lease.id, installment_ids: selected, amount: value, method,
        reference: reference || undefined, notes: notes || undefined,
        paid_at: paidAt ? new Date(`${paidAt}T12:00:00Z`).toISOString() : undefined,
      });
      setResult(r);
      onDone?.();
    } catch (e: unknown) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!result) return;
    setResending(true);
    try {
      await immoSend('POST', `/payments/${result.payment.id}/send`);
      setResult({ ...result, receipt: { ok: true } });
      toast.success('Reçu envoyé sur WhatsApp');
    } catch (e: unknown) {
      toast.error(errMsg(e));
    } finally {
      setResending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden">
        {result ? (
          <div className="space-y-4 py-2 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
            <div>
              <p className="text-sm text-gray-500">Loyer encaissé</p>
              <p className="text-3xl font-bold text-gray-900">{fcfa(result.payment.amount)}</p>
              <p className="text-sm text-gray-500">{dateFr(result.payment.paid_at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
            </div>
            <div className="rounded-xl border bg-gray-50 p-3 text-left text-sm space-y-1">
              <Row k="Locataire" v={lease?.tenant.full_name} />
              <Row k="Lot" v={`${lease?.unit.reference} · ${lease?.property.name}`} />
              <Row k="Mode" v={METHOD_LABELS[result.payment.method]} />
              {result.payment.reference && <Row k="Référence" v={result.payment.reference} />}
              <Row k="Reçu" v={result.payment.receipt_number} />
            </div>
            {result.receipt.ok ? (
              <p className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-700">Reçu tamponné envoyé sur WhatsApp au {lease?.tenant.phone}.</p>
            ) : (
              <p className="rounded-lg bg-orange-50 p-2 text-sm text-orange-700">
                {result.receipt.skipped ? "Envoi automatique du reçu désactivé." : `Reçu non envoyé : ${result.receipt.error}`}
              </p>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              {!result.receipt.ok && (
                <Button onClick={resend} disabled={resending}>
                  {resending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                  Envoyer le reçu sur WhatsApp
                </Button>
              )}
              <Button variant="outline" onClick={() => openImmoPdf(`/payments/${result.payment.id}/receipt.pdf`).catch((e) => toast.error(errMsg(e)))}>
                <FileDown className="mr-2 h-4 w-4" /> Voir le reçu
              </Button>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Terminer</Button>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Encaisser un loyer</DialogTitle>
              <DialogDescription>
                {lease ? `${lease.tenant.full_name} · lot ${lease.unit.reference} · ${lease.property.name}` : 'Chargement…'}
              </DialogDescription>
            </DialogHeader>
            {!lease ? (
              <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
            ) : openInst.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">Aucune échéance à régler : ce locataire est à jour.</p>
            ) : (
              <div className="space-y-5">
                <section>
                  <Label className="text-xs uppercase text-gray-500">1 · Échéance(s)</Label>
                  <div className="mt-2 space-y-2">
                    {openInst.map((i) => (
                      <label key={i.id} className={cn('flex cursor-pointer items-center gap-3 rounded-lg border p-3', selected.includes(i.id) && 'border-blue-500 bg-blue-50/50')}>
                        <Checkbox checked={selected.includes(i.id)} onCheckedChange={() => toggle(i)} />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-gray-900">{i.label}</p>
                          <p className="text-xs text-gray-500">
                            {i.status === 'EN_RETARD' ? `En retard depuis le ${dateFr(i.due_date)}` : `À payer avant le ${dateFr(i.due_date)}`}
                            {Number(i.amount_paid) > 0 && ` · déjà réglé ${fcfa(i.amount_paid)}`}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums">{fcfa(remaining(i))}</p>
                          <StatusPill map={INST_STATUS} value={i.status} />
                        </div>
                      </label>
                    ))}
                  </div>
                </section>

                <section>
                  <Label htmlFor="enc-amount" className="text-xs uppercase text-gray-500">2 · Montant reçu</Label>
                  <div className="mt-2 flex items-center gap-2">
                    <Input id="enc-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} className="text-lg font-semibold" />
                    <span className="text-sm text-gray-500">FCFA</span>
                  </div>
                  {value > 0 && value < due && <p className="mt-1 text-xs text-violet-700">Paiement partiel : reste {fcfa(due - value)} après cet encaissement.</p>}
                </section>

                <section>
                  <Label className="text-xs uppercase text-gray-500">3 · Mode de paiement</Label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {MAIN_METHODS.map((m) => (
                      <button
                        key={m} type="button" onClick={() => setMethod(m)}
                        className={cn('rounded-lg border px-3 py-3 text-sm font-semibold', method === m ? 'border-blue-600 bg-blue-50 text-blue-700' : 'bg-white text-gray-700 hover:bg-gray-50')}
                      >
                        {METHOD_LABELS[m]}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2 text-xs">
                    {(['CHEQUE', 'FREE_MONEY', 'AUTRE'] as PayMethod[]).map((m) => (
                      <button key={m} type="button" onClick={() => setMethod(m)} className={cn('rounded-full border px-2.5 py-1', method === m ? 'border-blue-600 bg-blue-50 text-blue-700' : 'text-gray-600')}>
                        {METHOD_LABELS[m]}
                      </button>
                    ))}
                  </div>
                  {method !== 'CASH' && (
                    <Input className="mt-2" placeholder={`Référence de la transaction ${METHOD_LABELS[method]}`} value={reference} onChange={(e) => setReference(e.target.value)} />
                  )}
                </section>

                <section className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="enc-date" className="text-xs text-gray-500">Date du paiement (si antérieure)</Label>
                    <Input id="enc-date" type="date" max={new Date().toISOString().slice(0, 10)} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
                  </div>
                  <div className="sm:col-span-2">
                    <Label htmlFor="enc-notes" className="text-xs text-gray-500">Observations (imprimées sur le reçu)</Label>
                    <Textarea id="enc-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </div>
                </section>
              </div>
            )}
            <DialogFooter>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Annuler</Button>
              <Button onClick={submit} disabled={busy || !lease || !openInst.length}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Encaisser {value > 0 ? fcfa(value) : ''}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Row({ k, v }: { k: string; v?: string | null }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-gray-500">{k}</span>
      <span className="min-w-0 break-words font-medium text-gray-900 text-right">{v || "—"}</span>
    </div>
  );
}
