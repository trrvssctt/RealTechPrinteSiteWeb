import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, Ban, FileDown, Loader2, MessageCircle, Pause, Pencil, Phone, Play, Send, Wallet, Bell, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  dateFr, fcfa, immoGet, immoSend, INST_STATUS, LEASE_STATUS, METHOD_LABELS, num, openImmoPdf, remaining, todayIso,
  UNIT_TYPES, type Installment, type LeaseDetail, type Payment,
  errMsg,
} from '@/lib/immo';
import { Avatar, Pill, StatusPill } from '@/components/immo/ImmoUi';
import EncaisserDialog from '@/components/immo/EncaisserDialog';
import RelanceDialog from '@/components/immo/RelanceDialog';
import { Field } from './ImmoBiens';

const OPEN = ['ACTIF', 'PREAVIS', 'EN_PAUSE', 'BROUILLON'];

export default function ImmoBailDetail() {
  const { id } = useParams();
  const [l, setL] = useState<LeaseDetail | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [remind, setRemind] = useState<Installment | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [avenant, setAvenant] = useState<{ rent_amount: string; charges_amount: string; payment_day: string; notes: string } | null>(null);
  const [exit, setExit] = useState<{ exit_date: string; reason: string } | null>(null);
  const [cancelPay, setCancelPay] = useState<{ p: Payment; reason: string } | null>(null);

  const load = useCallback(() => {
    if (id) immoGet<LeaseDetail>(`/leases/${id}`).then(setL).catch((e) => toast.error(errMsg(e)));
  }, [id]);
  useEffect(load, [load]);

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); toast.success(ok); load(); } catch (e: unknown) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };
  const pdf = (path: string) => openImmoPdf(path).catch((e) => toast.error(errMsg(e)));

  if (!l) return <Skeleton className="h-96 rounded-xl" />;

  const live = l.installments.filter((i) => i.status !== 'ANNULEE');
  const totalDue = live.reduce((s, i) => s + Number(i.amount_due), 0);
  const totalPaid = live.reduce((s, i) => s + Number(i.amount_paid), 0);
  const paidCount = live.filter((i) => i.status === 'PAYEE').length;
  const balance = l.installments.filter((i) => i.status === 'EN_RETARD').reduce((s, i) => s + remaining(i), 0);
  const today = todayIso();
  // Échéancier : par défaut les 3 dernières passées + les 6 suivantes
  const firstFuture = l.installments.findIndex((i) => i.due_date >= today);
  const from = Math.max(0, (firstFuture === -1 ? l.installments.length : firstFuture) - 3);
  const visible = showAll ? l.installments : l.installments.slice(from, from + 9);
  const isOpen = OPEN.includes(l.status);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-3">
          <Link to="/admin/immobilier/baux"><Button variant="ghost" size="icon"><ArrowLeft className="h-5 w-5" /></Button></Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-gray-900">Bail · Lot {l.unit.reference}</h1>
              <StatusPill map={LEASE_STATUS} value={l.status} />
              {balance > 0 && <Pill tone="red">Impayé {fcfa(balance)}</Pill>}
            </div>
            <p className="text-sm text-gray-500">{l.reference} · {l.tenant.full_name} · {l.property.name}{l.property.address ? `, ${l.property.address}` : ''}</p>
          </div>
        </div>
        {isOpen && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setPayOpen(true)}><Wallet className="mr-2 h-4 w-4" />Encaisser</Button>
            <Button variant="outline" onClick={() => setAvenant({ rent_amount: String(Math.round(Number(l.rent_amount))), charges_amount: String(Math.round(Number(l.charges_amount))), payment_day: String(l.payment_day), notes: l.notes || '' })}>
              <Pencil className="mr-2 h-4 w-4" />Avenant
            </Button>
            {l.status === 'ACTIF' && <Button variant="outline" disabled={busy === 'pause'} onClick={() => run('pause', () => immoSend('POST', `/leases/${l.id}/pause`), 'Bail mis en pause : plus aucun envoi automatique')}><Pause className="mr-2 h-4 w-4" />Pause</Button>}
            {l.status === 'EN_PAUSE' && <Button variant="outline" disabled={busy === 'pause'} onClick={() => run('pause', () => immoSend('POST', `/leases/${l.id}/resume`), 'Bail réactivé')}><Play className="mr-2 h-4 w-4" />Réactiver</Button>}
            {l.status !== 'PREAVIS' && <Button variant="outline" className="text-red-600" onClick={() => setExit({ exit_date: today, reason: '' })}><LogOut className="mr-2 h-4 w-4" />Préavis / sortie</Button>}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border bg-white p-5 shadow-sm lg:col-span-2">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-sm text-gray-500">Encaissé sur l'échéancier</p>
              <p className="text-2xl font-bold">{num(totalPaid)} <span className="text-base font-normal text-gray-500">sur {fcfa(totalDue)}</span></p>
            </div>
            <p className="text-sm text-gray-500">{paidCount} échéance(s) payée(s) sur {live.length}</p>
          </div>
          <Progress className="mt-3 h-2" value={totalDue ? (totalPaid / totalDue) * 100 : 0} />
          <p className="mt-2 text-xs text-gray-500">
            {l.status === 'PREAVIS' ? `Préavis : sortie le ${dateFr(l.exit_date)}` : l.tacit_renewal && isOpen ? `Renouvellement tacite : ${dateFr(l.end_date)}` : `Fin : ${dateFr(l.end_date)}`}
          </p>

          <div className="mt-5 flex items-center justify-between">
            <h2 className="font-semibold text-gray-900">Échéancier</h2>
            {l.installments.length > 9 && <button className="text-sm text-blue-700" onClick={() => setShowAll(!showAll)}>{showAll ? 'Réduire' : `Tout voir (${l.installments.length})`}</button>}
          </div>
          <div className="mt-2 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Échéance</TableHead><TableHead>Période</TableHead><TableHead className="text-right">Montant</TableHead><TableHead>Statut</TableHead><TableHead>Facture</TableHead><TableHead className="text-right">Actions</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((i) => (
                  <TableRow key={i.id} className={i.status === 'ANNULEE' ? 'opacity-50' : ''}>
                    <TableCell className="whitespace-nowrap">
                      <p className="font-medium">{dateFr(i.due_date)}</p>
                      <p className="text-xs text-gray-500">{i.seq === 1 && Number(i.deposit) > 0 ? 'Signature : caution + 1er loyer' : i.label}</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-gray-500">{dateFr(i.period_start, { day: '2-digit', month: '2-digit' })} → {dateFr(i.period_end, { day: '2-digit', month: '2-digit', year: '2-digit' })}</TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">
                      {num(i.amount_due)}
                      {Number(i.amount_paid) > 0 && i.status !== 'PAYEE' && <p className="text-xs text-violet-700">payé {num(i.amount_paid)}</p>}
                    </TableCell>
                    <TableCell>
                      <StatusPill map={INST_STATUS} value={i.status} />
                      {i.status === 'EN_RETARD' && <p className="mt-0.5 text-xs text-red-600">{Math.round((Date.parse(today) - Date.parse(i.due_date)) / 86400000)} j de retard</p>}
                      {i.notes && i.status === 'PAYEE' && !i.invoice_number && <p className="mt-0.5 text-[11px] text-gray-400">avant l'application</p>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {i.invoice_number ? (
                        <>
                          <span className="font-medium text-gray-800">{i.invoice_number}</span>
                          <p className={i.invoice_sent_at ? 'text-emerald-700' : i.invoice_send_error ? 'text-orange-700' : 'text-gray-400'} title={i.invoice_send_error || ''}>
                            {i.invoice_sent_at ? `envoyée le ${dateFr(i.invoice_sent_at, { day: 'numeric', month: 'short' })}` : i.invoice_send_error ? 'échec d’envoi' : 'non envoyée'}
                          </p>
                        </>
                      ) : <span className="text-gray-400">—</span>}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {i.status !== 'ANNULEE' && (
                        <>
                          <Button size="icon" variant="ghost" title="Voir la facture" onClick={() => pdf(`/installments/${i.id}/invoice.pdf`)}><FileDown className="h-4 w-4" /></Button>
                          {!['PAYEE'].includes(i.status) && isOpen && (
                            <Button size="icon" variant="ghost" title="Envoyer la facture sur WhatsApp" disabled={busy === i.id}
                              onClick={() => run(i.id, () => immoSend('POST', `/installments/${i.id}/send`), 'Facture envoyée sur WhatsApp')}>
                              {busy === i.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                            </Button>
                          )}
                          {i.status === 'EN_RETARD' && <Button size="icon" variant="ghost" title="Relancer" onClick={() => setRemind(i)}><Bell className="h-4 w-4 text-red-600" /></Button>}
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="flex items-center gap-3">
              <Avatar name={l.tenant.full_name} className="h-11 w-11" />
              <div className="min-w-0">
                <p className="font-semibold text-gray-900">{l.tenant.full_name}</p>
                <p className="text-sm text-gray-500">{l.tenant.phone}</p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <a href={`tel:${l.tenant.phone}`} className="flex-1"><Button variant="outline" className="w-full"><Phone className="mr-2 h-4 w-4" />Appeler</Button></a>
              <a href={`https://wa.me/${(l.tenant.phone.replace(/\D/g, '').length === 9 ? '221' : '') + l.tenant.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="flex-1">
                <Button variant="outline" className="w-full"><MessageCircle className="mr-2 h-4 w-4 text-emerald-600" />WhatsApp</Button>
              </a>
            </div>
            {!l.tenant.whatsapp_opt_in && <p className="mt-2 text-xs text-orange-700">Envois WhatsApp automatiques désactivés pour ce locataire.</p>}
          </div>

          <div className="rounded-xl border bg-white p-5 shadow-sm text-sm">
            <h2 className="mb-3 font-semibold text-gray-900">Conditions du contrat</h2>
            <Info k="Lot" v={`${l.unit.reference} · ${UNIT_TYPES[l.unit.type]}${l.unit.rooms != null ? ` · ${l.unit.rooms} pièce(s)` : ''}`} />
            <Info k="Loyer mensuel" v={fcfa(l.rent_amount)} />
            {Number(l.charges_amount) > 0 && <Info k="Charges" v={fcfa(l.charges_amount)} />}
            <Info k={`Caution (${Number(l.deposit_months)} mois)`} v={fcfa(l.deposit_amount)} />
            <Info k="Paiement" v={`Au plus tard le ${l.payment_day}${l.frequency === 'TRIMESTRIEL' ? ' (trimestriel)' : ''}`} />
            <Info k="Début" v={dateFr(l.start_date)} />
            <Info k="Durée" v={`${l.duration_months} mois${l.tacit_renewal ? ' renouvelable' : ''}`} />
            {l.max_occupants && <Info k="Occupants" v={`${l.max_occupants} au maximum`} />}
            <Info k="Préavis" v={`${l.notice_months} mois`} />
            {l.clauses?.length > 0 && (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-gray-600">{l.clauses.map((c, k) => <li key={k}>{c}</li>)}</ul>
            )}
            {l.exit_reason && <p className="mt-3 rounded bg-orange-50 p-2 text-xs text-orange-800">Sortie : {l.exit_reason}</p>}
          </div>
        </div>
      </div>

      <div className="rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-gray-900">Encaissements et reçus</h2>
        {l.payments.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">Aucun encaissement pour ce bail.</p> : (
          <div className="mt-2 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Reçu</TableHead><TableHead>Date</TableHead><TableHead>Échéances</TableHead><TableHead>Mode</TableHead><TableHead className="text-right">Montant</TableHead><TableHead>WhatsApp</TableHead><TableHead className="text-right">Actions</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {l.payments.map((p) => (
                  <TableRow key={p.id} className={p.cancelled_at ? 'opacity-60' : ''}>
                    <TableCell className="whitespace-nowrap font-medium">{p.receipt_number}{p.cancelled_at && <Pill tone="red" className="ml-2">Annulé</Pill>}</TableCell>
                    <TableCell className="whitespace-nowrap">{dateFr(p.paid_at)}</TableCell>
                    <TableCell className="text-xs text-gray-600">{(p.allocations || []).map((a) => `${a.label} (${num(a.amount)})`).join(', ')}</TableCell>
                    <TableCell className="whitespace-nowrap">{METHOD_LABELS[p.method]}{p.reference && <p className="text-xs text-gray-500">{p.reference}</p>}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{num(p.amount)}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {p.receipt_sent_at ? <span className="text-emerald-700">envoyé</span> : p.receipt_send_error ? <span className="text-orange-700" title={p.receipt_send_error}>échec</span> : <span className="text-gray-400">—</span>}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button size="icon" variant="ghost" title="Voir le reçu" onClick={() => pdf(`/payments/${p.id}/receipt.pdf`)}><FileDown className="h-4 w-4" /></Button>
                      {!p.cancelled_at && (
                        <>
                          <Button size="icon" variant="ghost" title="Renvoyer le reçu sur WhatsApp" disabled={busy === p.id}
                            onClick={() => run(p.id, () => immoSend('POST', `/payments/${p.id}/send`), 'Reçu envoyé sur WhatsApp')}>
                            {busy === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                          </Button>
                          <Button size="icon" variant="ghost" title="Annuler l'encaissement" className="text-red-600" onClick={() => setCancelPay({ p, reason: '' })}><Ban className="h-4 w-4" /></Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {l.reminders.length > 0 && (
        <div className="rounded-xl border bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-gray-900">Relances</h2>
          <div className="mt-2 divide-y text-sm">
            {l.reminders.map((r) => (
              <div key={r.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0"><p className="font-medium">{r.label} · {r.kind === 'AUTO' ? 'automatique' : 'manuelle'}</p><p className="truncate text-xs text-gray-500">{r.message}</p></div>
                <div className="text-right text-xs">
                  <p>{dateFr(r.created_at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                  {r.status === 'sent' ? <span className="text-emerald-700">envoyée</span> : <span className="text-orange-700" title={r.error || ''}>échec</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <EncaisserDialog leaseId={l.id} open={payOpen} onOpenChange={setPayOpen} onDone={load} />
      <RelanceDialog installmentId={remind?.id || null} tenantName={l.tenant.full_name} open={!!remind} onOpenChange={(o) => !o && setRemind(null)} onDone={load} />

      {/* Avenant */}
      <Dialog open={!!avenant} onOpenChange={(o) => !o && setAvenant(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Avenant au bail</DialogTitle>
            <DialogDescription>Les nouvelles conditions s'appliquent aux échéances pas encore facturées. Les factures déjà émises ne changent pas.</DialogDescription>
          </DialogHeader>
          {avenant && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Loyer mensuel (FCFA)"><Input inputMode="numeric" value={avenant.rent_amount} onChange={(e) => setAvenant({ ...avenant, rent_amount: e.target.value.replace(/\D/g, '') })} /></Field>
              <Field label="Charges (FCFA)"><Input inputMode="numeric" value={avenant.charges_amount} onChange={(e) => setAvenant({ ...avenant, charges_amount: e.target.value.replace(/\D/g, '') })} /></Field>
              <Field label="Paiement au plus tard le"><Input inputMode="numeric" value={avenant.payment_day} onChange={(e) => setAvenant({ ...avenant, payment_day: e.target.value.replace(/\D/g, '') })} /></Field>
              <div className="sm:col-span-2"><Field label="Notes"><Textarea rows={2} value={avenant.notes} onChange={(e) => setAvenant({ ...avenant, notes: e.target.value })} /></Field></div>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAvenant(null)}>Annuler</Button>
            <Button disabled={busy === 'avenant'} onClick={() => avenant && run('avenant', async () => {
              await immoSend('PATCH', `/leases/${l.id}`, { rent_amount: Number(avenant.rent_amount), charges_amount: Number(avenant.charges_amount || 0), payment_day: Number(avenant.payment_day), notes: avenant.notes });
              setAvenant(null);
            }, 'Avenant enregistré')}>Enregistrer l'avenant</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Préavis / sortie */}
      <Dialog open={!!exit} onOpenChange={(o) => !o && setExit(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Préavis ou sortie du locataire</DialogTitle>
            <DialogDescription>Date future : le bail passe en préavis. Date passée ou du jour : il est résilié et le lot redevient libre. Les échéances qui commencent après la sortie sont annulées.</DialogDescription>
          </DialogHeader>
          {exit && (
            <div className="space-y-3">
              <Field label="Date de sortie"><Input type="date" value={exit.exit_date} onChange={(e) => setExit({ ...exit, exit_date: e.target.value })} /></Field>
              <Field label="Motif (obligatoire)"><Textarea rows={3} value={exit.reason} onChange={(e) => setExit({ ...exit, reason: e.target.value })} /></Field>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setExit(null)}>Annuler</Button>
            <Button variant="destructive" disabled={busy === 'exit' || !exit || exit.reason.trim().length < 5} onClick={() => exit && run('exit', async () => {
              await immoSend('POST', `/leases/${l.id}/terminate`, exit);
              setExit(null);
            }, exit.exit_date > today ? 'Préavis enregistré' : 'Bail résilié')}>Confirmer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Annulation d'un encaissement */}
      <Dialog open={!!cancelPay} onOpenChange={(o) => !o && setCancelPay(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Annuler l'encaissement {cancelPay?.p.receipt_number} ?</DialogTitle>
            <DialogDescription>{cancelPay && `${fcfa(cancelPay.p.amount)} seront retirés des échéances concernées. Le reçu sera marqué « ANNULÉ ».`}</DialogDescription>
          </DialogHeader>
          {cancelPay && <Field label="Motif (obligatoire)"><Textarea rows={2} value={cancelPay.reason} onChange={(e) => setCancelPay({ ...cancelPay, reason: e.target.value })} /></Field>}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelPay(null)}>Fermer</Button>
            <Button variant="destructive" disabled={!cancelPay || cancelPay.reason.trim().length < 5 || busy === 'cancel'} onClick={() => cancelPay && run('cancel', async () => {
              await immoSend('POST', `/payments/${cancelPay.p.id}/cancel`, { reason: cancelPay.reason });
              setCancelPay(null);
            }, 'Encaissement annulé')}>Annuler l'encaissement</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-dashed py-1.5 last:border-0">
      <span className="text-gray-500">{k}</span>
      <span className="text-right font-medium text-gray-900">{v}</span>
    </div>
  );
}
