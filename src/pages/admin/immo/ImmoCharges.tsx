import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Check, Droplets, FileDown, Loader2, Plus, Undo2, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import {
  CHARGE_KINDS, CHARGE_STATUS, METHOD_LABELS, UNIT_TYPES, dateFr, errMsg, fcfa, floorLabel, immoGet, immoSend, num, openImmoPdf, splitCharge,
  type ChargeBill, type ChargeKind, type ChargePrefill, type PayMethod, type Property,
} from '@/lib/immo';
import { Empty, ImmoHeader, Kpi, Pill, StatusPill } from '@/components/immo/ImmoUi';

const KIND_ICON = { EAU: Droplets, ELECTRICITE: Zap };
const prevMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); };
const monthEnd = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

export default function ImmoCharges() {
  const [list, setList] = useState<ChargeBill[] | null>(null);
  const [open, setOpen] = useState<ChargeBill | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    immoGet<ChargeBill[]>('/charges').then(setList).catch((e) => { toast.error(errMsg(e)); setList([]); });
  }, []);
  useEffect(load, [load]);
  const openBill = (id: string) => immoGet<ChargeBill>(`/charges/${id}`).then(setOpen).catch((e) => toast.error(errMsg(e)));

  const active = (list || []).filter((b) => b.status === 'EMISE');
  const due = active.reduce((s, b) => s + Number(b.billed || 0) - Number(b.collected || 0), 0);

  return (
    <div>
      <ImmoHeader title="Eau et électricité" subtitle="Facture du compteur (SDE, Senelec) répartie par personne : une facture par logement"
        actions={<Button onClick={() => setCreating(true)}><Plus className="mr-1 h-4 w-4" />Nouvelle facture</Button>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Kpi label="Factures réparties" value={list ? active.length : '…'} sub="hors annulées" tone="blue" />
        <Kpi label="Reste à encaisser" value={`${num(due)} FCFA`} sub="parts des locataires non payées" tone="orange" />
        <Kpi label="Encaissé" value={`${num(active.reduce((s, b) => s + Number(b.collected || 0), 0))} FCFA`} tone="green" />
      </div>
      <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
        {!list ? <Skeleton className="h-64" /> : list.length === 0 ? (
          <Empty title="Aucune facture" text="Saisissez la facture d'un compteur pour la répartir entre les locataires." />
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Facture</TableHead><TableHead>Bien</TableHead><TableHead className="text-right">Montant</TableHead><TableHead className="text-right">Par personne</TableHead><TableHead>Payés</TableHead><TableHead>Échéance</TableHead></TableRow></TableHeader>
            <TableBody>
              {list.map((b) => {
                const Icon = KIND_ICON[b.kind];
                return (
                  <TableRow key={b.id} className={cn('cursor-pointer', b.status === 'ANNULEE' && 'opacity-60')} onClick={() => openBill(b.id)}>
                    <TableCell><span className="flex items-center gap-2 font-medium first-letter:uppercase"><Icon className="h-4 w-4 text-blue-600" />{b.label}</span>{b.provider_ref && <p className="text-xs text-gray-500">N° {b.provider_ref}</p>}</TableCell>
                    <TableCell>{b.property_name}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(b.total_amount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(b.per_person)} <span className="text-xs text-gray-500">× {b.persons_total}</span></TableCell>
                    <TableCell>{b.status === 'ANNULEE' ? <Pill tone="gray">Annulée</Pill> : `${b.paid_count}/${b.shares_count}`}</TableCell>
                    <TableCell className="whitespace-nowrap">{dateFr(b.due_date)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
      <NewChargeDialog open={creating} onOpenChange={setCreating} onCreated={(b) => { load(); setOpen(b); }} />
      <ChargeDetailDialog bill={open} onClose={() => setOpen(null)} onChanged={() => { load(); if (open) openBill(open.id); }} />
    </div>
  );
}

function NewChargeDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (b: ChargeBill) => void }) {
  const [props, setProps] = useState<Property[]>([]);
  const [propertyId, setPropertyId] = useState('');
  const [pre, setPre] = useState<ChargePrefill | null>(null);
  const [kind, setKind] = useState<ChargeKind>('EAU');
  const [month, setMonth] = useState(prevMonth());
  const [total, setTotal] = useState('');
  const [ref, setRef] = useState('');
  const [due, setDue] = useState(inDays(10));
  const [other, setOther] = useState(0);
  const [persons, setPersons] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open && !props.length) immoGet<Property[]>('/properties').then((l) => { setProps(l); if (l.length === 1) setPropertyId(l[0].id); }).catch(() => {}); }, [open, props.length]);
  useEffect(() => {
    if (!propertyId) return;
    setPre(null);
    immoGet<ChargePrefill>(`/charges/prefill/${propertyId}`).then((p) => { setPre(p); setPersons(Object.fromEntries(p.leases.map((l) => [l.lease_id, Number(l.persons) || 1]))); })
      .catch((e) => toast.error(errMsg(e)));
  }, [propertyId]);
  useEffect(() => { setOther(pre?.last.find((l) => l.kind === kind)?.other_persons || 0); }, [pre, kind]);

  const leases = pre?.leases || [];
  const calc = useMemo(() => splitCharge(Number(total) || 0, leases.map((l) => persons[l.lease_id] || 0), other), [total, leases, persons, other]);

  const save = async () => {
    setBusy(true);
    try {
      const b = await immoSend<ChargeBill>('POST', '/charges', {
        property_id: propertyId, kind, period_start: `${month}-01`, period_end: monthEnd(month), total_amount: Number(total),
        provider_ref: ref, due_date: due, other_persons: other, shares: leases.map((l) => ({ lease_id: l.lease_id, persons: persons[l.lease_id] || 0 })),
      });
      toast.success(`${b.shares?.length || 0} facture(s) créée(s)`);
      onOpenChange(false); setTotal(''); setRef('');
      onCreated(b);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>Nouvelle facture à répartir</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex gap-2 sm:col-span-2">
            {(Object.keys(CHARGE_KINDS) as ChargeKind[]).map((k) => (
              <Button key={k} type="button" variant={kind === k ? 'default' : 'outline'} onClick={() => setKind(k)}>{CHARGE_KINDS[k]}</Button>
            ))}
          </div>
          <label className="text-sm sm:col-span-2">Bien
            <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className="mt-1 h-10 w-full rounded-md border bg-white px-3">
              <option value="">Choisir…</option>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="text-sm">Mois<Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="mt-1" /></label>
          <label className="text-sm">À payer avant<Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="mt-1" /></label>
          <label className="text-sm">Montant total de la facture (FCFA)<Input inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, ''))} className="mt-1" /></label>
          <label className="text-sm">N° facture {kind === 'EAU' ? 'SDE' : 'Senelec'}<Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Facultatif" className="mt-1" /></label>
        </div>
        {propertyId && (!pre ? <Skeleton className="h-32" /> : (
          <div className="rounded-lg border">
            <Table>
              <TableHeader><TableRow><TableHead>Locataire</TableHead><TableHead>Logement</TableHead><TableHead className="w-24">Personnes</TableHead><TableHead className="text-right">Part</TableHead></TableRow></TableHeader>
              <TableBody>
                {leases.map((l, i) => (
                  <TableRow key={l.lease_id} className={cn(!persons[l.lease_id] && 'opacity-50')}>
                    <TableCell className="font-medium">{l.tenant_name}</TableCell>
                    <TableCell className="text-sm">{[UNIT_TYPES[l.unit_type] || l.unit_type, floorLabel(l.floor), `lot ${l.unit_ref}`].filter(Boolean).join(' · ')}</TableCell>
                    <TableCell><Input type="number" min={0} max={100} value={persons[l.lease_id] ?? 0} onChange={(e) => setPersons((p) => ({ ...p, [l.lease_id]: Math.max(0, Number(e.target.value) || 0) }))} className="h-8" /></TableCell>
                    <TableCell className="text-right tabular-nums">{num(calc.amounts[i])}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-gray-50">
                  <TableCell colSpan={2} className="text-sm">Autres personnes non facturées <span className="text-xs text-gray-500">(gardien, propriétaire…)</span></TableCell>
                  <TableCell><Input type="number" min={0} value={other} onChange={(e) => setOther(Math.max(0, Number(e.target.value) || 0))} className="h-8" /></TableCell>
                  <TableCell />
                </TableRow>
              </TableBody>
            </Table>
            <p className="border-t px-4 py-2 text-sm">
              <b>{fcfa(calc.perPerson)}</b> par personne · {calc.personsTotal} personne(s) · facturé : {num(calc.amounts.reduce((s, a) => s + a, 0))} FCFA
            </p>
          </div>
        ))}
        <p className="text-xs text-gray-500">Mettez 0 personne pour ne pas facturer un logement. Le nombre saisi est retenu pour la prochaine facture.</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fermer</Button>
          <Button disabled={busy || !propertyId || !(Number(total) > 0) || !leases.length} onClick={save}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Créer les factures</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChargeDetailDialog({ bill, onClose, onChanged }: { bill: ChargeBill | null; onClose: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [method, setMethod] = useState<PayMethod>('CASH');
  const [reason, setReason] = useState('');
  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); toast.success(ok); onChanged(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };
  if (!bill) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle className="first-letter:uppercase">{bill.label} · {bill.property_name}</DialogTitle></DialogHeader>
        <p className="text-sm text-gray-600">
          Facture {bill.provider_ref ? `n° ${bill.provider_ref} ` : ''}de {fcfa(bill.total_amount)} ÷ {bill.persons_total} personnes = <b>{fcfa(bill.per_person)}</b> par personne · à payer avant le {dateFr(bill.due_date)}
          {bill.other_persons ? ` · ${bill.other_persons} non facturée(s)` : ''}
        </p>
        {bill.status === 'ANNULEE' && <p className="rounded-md bg-red-50 p-2 text-sm text-red-700">Annulée : {bill.cancel_reason}</p>}
        <div className="flex items-center gap-2 text-sm">Mode pour « Payée » :
          <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)} className="h-8 rounded-md border bg-white px-2">
            {(['CASH', 'WAVE', 'ORANGE_MONEY', 'TRANSFER', 'CHEQUE', 'AUTRE'] as PayMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
          </select>
        </div>
        <Table>
          <TableHeader><TableRow><TableHead>N°</TableHead><TableHead>Locataire</TableHead><TableHead>Logement</TableHead><TableHead className="text-right">Montant</TableHead><TableHead>Statut</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
          <TableBody>
            {(bill.shares || []).map((s) => (
              <TableRow key={s.id}>
                <TableCell className="whitespace-nowrap font-medium">{s.invoice_number}</TableCell>
                <TableCell><Link to={`/admin/immobilier/baux/${s.lease_id}`} className="hover:underline">{s.tenant_name}</Link></TableCell>
                <TableCell className="text-sm">{[UNIT_TYPES[s.unit_type || ''] || s.unit_type, floorLabel(s.floor), `lot ${s.unit_ref}`].filter(Boolean).join(' · ')}<p className="text-xs text-gray-500">{s.persons} pers.</p></TableCell>
                <TableCell className="text-right tabular-nums">{num(s.amount)}</TableCell>
                <TableCell><StatusPill map={CHARGE_STATUS} value={s.status} />{s.paid_at && <p className="text-xs text-gray-500">{dateFr(s.paid_at)} · {s.paid_method ? METHOD_LABELS[s.paid_method] : ''}</p>}</TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <Button size="icon" variant="ghost" title="PDF" onClick={() => openImmoPdf(`/charge-shares/${s.id}/invoice.pdf`).catch((e) => toast.error(errMsg(e)))}><FileDown className="h-4 w-4" /></Button>
                  {s.status === 'EMISE' && <Button size="icon" variant="ghost" title="Marquer payée" disabled={busy === s.id} onClick={() => act(s.id, () => immoSend('POST', `/charge-shares/${s.id}/pay`, { method }), 'Payée')}><Check className="h-4 w-4 text-emerald-600" /></Button>}
                  {s.status === 'PAYEE' && <Button size="icon" variant="ghost" title="Annuler le paiement" disabled={busy === s.id} onClick={() => act(s.id, () => immoSend('POST', `/charge-shares/${s.id}/unpay`), 'Paiement retiré')}><Undo2 className="h-4 w-4" /></Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {bill.status === 'EMISE' && (
          <div className="flex gap-2 border-t pt-3">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motif d'annulation (montant erroné, doublon…)" />
            <Button variant="destructive" disabled={reason.trim().length < 5 || busy === 'cancel'} onClick={() => act('cancel', () => immoSend('POST', `/charges/${bill.id}/cancel`, { reason }), 'Facture annulée')}>Annuler la facture</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
