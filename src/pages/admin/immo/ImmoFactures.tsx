import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { FileDown, Loader2, Search, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { dateFr, immoGet, immoSend, INST_STATUS, METHOD_LABELS, num, openImmoPdf, type Installment, type Payment, errMsg } from '@/lib/immo';
import { ImmoHeader, Kpi, Pill, StatusPill } from '@/components/immo/ImmoUi';

export default function ImmoFactures() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('onglet') === 'recus' ? 'recus' : 'factures';
  const failuresOnly = params.get('echecs') === '1';
  const [inv, setInv] = useState<Installment[] | null>(null);
  const [pays, setPays] = useState<Payment[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    immoGet<Installment[]>('/installments?issued=1').then(setInv).catch((e) => { toast.error(errMsg(e)); setInv([]); });
    immoGet<Payment[]>('/payments').then(setPays).catch((e) => { toast.error(errMsg(e)); setPays([]); });
  }, []);
  useEffect(load, [load]);

  const match = (vals: (string | null | undefined)[]) => { const s = q.trim().toLowerCase(); return !s || vals.some((v) => v?.toLowerCase().includes(s)); };
  const invShown = useMemo(() => (inv || [])
    .filter((i) => !failuresOnly || (i.invoice_send_error && !i.invoice_sent_at && !['PAYEE', 'ANNULEE'].includes(i.status)))
    .filter((i) => match([i.invoice_number, i.tenant_name, i.unit_ref, i.label])), [inv, q, failuresOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const payShown = useMemo(() => (pays || [])
    .filter((p) => !failuresOnly || (p.receipt_send_error && !p.receipt_sent_at && !p.cancelled_at))
    .filter((p) => match([p.receipt_number, p.tenant_name, p.unit_ref, p.reference])), [pays, q, failuresOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (key: string, path: string, ok: string) => {
    setBusy(key);
    try { await immoSend('POST', path); toast.success(ok); load(); } catch (e: unknown) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };
  const pdf = (path: string) => openImmoPdf(path).catch((e) => toast.error(errMsg(e)));

  const sentCount = (inv || []).filter((i) => i.invoice_sent_at).length;
  const monthPays = (pays || []).filter((p) => !p.cancelled_at && p.paid_at.slice(0, 7) === new Date().toISOString().slice(0, 7));

  return (
    <div>
      <ImmoHeader title="Factures et reçus" subtitle="Factures de location émises et reçus de paiement, avec leur envoi WhatsApp" />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Kpi label="Factures émises" value={inv ? inv.length : '…'} sub={`${sentCount} envoyée(s) sur WhatsApp`} tone="blue" />
        <Kpi label="Encaissé ce mois-ci" value={`${num(monthPays.reduce((s, p) => s + Number(p.amount), 0))} FCFA`} sub={`${monthPays.length} reçu(s)`} tone="green" />
        <Kpi label="Envois en échec" tone="orange"
          value={(inv || []).filter((i) => i.invoice_send_error && !i.invoice_sent_at && !['PAYEE', 'ANNULEE'].includes(i.status)).length + (pays || []).filter((p) => p.receipt_send_error && !p.receipt_sent_at && !p.cancelled_at).length}
          sub="À renvoyer une fois WhatsApp connecté" />
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-2">
          {[['factures', 'Factures'], ['recus', 'Reçus']].map(([k, label]) => (
            <button key={k} onClick={() => setParams({ onglet: k, ...(failuresOnly ? { echecs: '1' } : {}) })} className={cn('rounded-full border px-3 py-1 text-sm', tab === k ? 'border-blue-600 bg-blue-50 text-blue-700' : 'bg-white text-gray-600')}>{label}</button>
          ))}
          <button onClick={() => setParams({ onglet: tab, ...(failuresOnly ? {} : { echecs: '1' }) })} className={cn('rounded-full border px-3 py-1 text-sm', failuresOnly ? 'border-orange-500 bg-orange-50 text-orange-700' : 'bg-white text-gray-600')}>Échecs d'envoi seulement</button>
        </div>
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <Input className="pl-9" placeholder="N°, locataire, lot" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <div className="rounded-xl border bg-white shadow-sm overflow-x-auto">
        {tab === 'factures' ? (
          !inv ? <Skeleton className="h-64" /> : (
            <Table>
              <TableHeader><TableRow><TableHead>N° facture</TableHead><TableHead>Locataire</TableHead><TableHead>Période</TableHead><TableHead>Échéance</TableHead><TableHead className="text-right">Montant</TableHead><TableHead>Statut</TableHead><TableHead>WhatsApp</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>
                {invShown.length === 0 && <TableRow><TableCell colSpan={8} className="py-10 text-center text-gray-500">Aucune facture.</TableCell></TableRow>}
                {invShown.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-medium whitespace-nowrap">{i.invoice_number}</TableCell>
                    <TableCell><Link to={`/admin/immobilier/baux/${i.lease_id}`} className="hover:underline">{i.tenant_name}</Link><p className="text-xs text-gray-500">Lot {i.unit_ref} · {i.property_name}</p></TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{i.label}</TableCell>
                    <TableCell className="whitespace-nowrap">{dateFr(i.due_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(i.amount_due)}</TableCell>
                    <TableCell><StatusPill map={INST_STATUS} value={i.status} /></TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {i.invoice_sent_at ? <span className="text-emerald-700">envoyée le {dateFr(i.invoice_sent_at, { day: 'numeric', month: 'short' })}</span>
                        : i.invoice_send_error ? <Pill tone="orange" className="max-w-[180px] truncate"><span title={i.invoice_send_error}>échec</span></Pill> : <span className="text-gray-400">non envoyée</span>}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button size="icon" variant="ghost" title="Voir le PDF" onClick={() => pdf(`/installments/${i.id}/invoice.pdf`)}><FileDown className="h-4 w-4" /></Button>
                      {!['PAYEE', 'ANNULEE'].includes(i.status) && (
                        <Button size="icon" variant="ghost" title="Envoyer sur WhatsApp" disabled={busy === i.id} onClick={() => send(i.id, `/installments/${i.id}/send`, 'Facture envoyée')}>
                          {busy === i.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )
        ) : (
          !pays ? <Skeleton className="h-64" /> : (
            <Table>
              <TableHeader><TableRow><TableHead>N° reçu</TableHead><TableHead>Locataire</TableHead><TableHead>Date</TableHead><TableHead>Mode</TableHead><TableHead className="text-right">Montant</TableHead><TableHead>WhatsApp</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>
                {payShown.length === 0 && <TableRow><TableCell colSpan={7} className="py-10 text-center text-gray-500">Aucun reçu.</TableCell></TableRow>}
                {payShown.map((p) => (
                  <TableRow key={p.id} className={p.cancelled_at ? 'opacity-60' : ''}>
                    <TableCell className="font-medium whitespace-nowrap">{p.receipt_number}{p.cancelled_at && <Pill tone="red" className="ml-2">Annulé</Pill>}</TableCell>
                    <TableCell><Link to={`/admin/immobilier/baux/${p.lease_id}`} className="hover:underline">{p.tenant_name}</Link><p className="text-xs text-gray-500">Lot {p.unit_ref} · {p.property_name}</p></TableCell>
                    <TableCell className="whitespace-nowrap">{dateFr(p.paid_at)}</TableCell>
                    <TableCell className="whitespace-nowrap">{METHOD_LABELS[p.method]}{p.reference && <p className="text-xs text-gray-500">{p.reference}</p>}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{num(p.amount)}</TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {p.receipt_sent_at ? <span className="text-emerald-700">envoyé</span> : p.receipt_send_error ? <Pill tone="orange"><span title={p.receipt_send_error}>échec</span></Pill> : <span className="text-gray-400">—</span>}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button size="icon" variant="ghost" title="Voir le PDF" onClick={() => pdf(`/payments/${p.id}/receipt.pdf`)}><FileDown className="h-4 w-4" /></Button>
                      {!p.cancelled_at && (
                        <Button size="icon" variant="ghost" title="Envoyer sur WhatsApp" disabled={busy === p.id} onClick={() => send(p.id, `/payments/${p.id}/send`, 'Reçu envoyé')}>
                          {busy === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )
        )}
      </div>
    </div>
  );
}
