import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2, Plus, Search, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  dateFr, fcfa, immoGet, immoSend, LEASE_STATUS, num, todayIso, UNIT_TYPES, type Lease, type Tenant, type Unit,
  errMsg,
} from '@/lib/immo';
import { Avatar, Empty, ImmoHeader, Pill, StatusPill } from '@/components/immo/ImmoUi';
import EncaisserDialog from '@/components/immo/EncaisserDialog';
import { Field } from './ImmoBiens';
import { emptyTenant, TenantDialog, type TenantForm } from './ImmoLocataires';

const OPEN = ['ACTIF', 'PREAVIS', 'EN_PAUSE', 'BROUILLON'];
const FILTERS: [string, string][] = [['OPEN', 'En cours'], ['LATE', 'En retard'], ['RENEW', 'À renouveler'], ['CLOSED', 'Clôturés'], ['ALL', 'Tous']];

export default function ImmoBaux() {
  const [rows, setRows] = useState<Lease[] | null>(null);
  const [filter, setFilter] = useState('OPEN');
  const [q, setQ] = useState('');
  const [params, setParams] = useSearchParams();
  const [payLease, setPayLease] = useState<string | null>(null);
  const wizardOpen = params.get('nouveau') === '1';

  const load = useCallback(() => {
    immoGet<Lease[]>('/leases').then(setRows).catch((e) => { toast.error(errMsg(e)); setRows([]); });
  }, []);
  useEffect(load, [load]);

  const in60 = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const pred: Record<string, (l: Lease) => boolean> = {
    OPEN: (l) => OPEN.includes(l.status),
    LATE: (l) => Number(l.balance_due) > 0,
    RENEW: (l) => OPEN.includes(l.status) && l.end_date <= in60,
    CLOSED: (l) => !OPEN.includes(l.status),
    ALL: () => true,
  };
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || []).filter(pred[filter]).filter((l) => !s || [l.tenant_name, l.unit_ref, l.property_name, l.reference].some((v) => v?.toLowerCase().includes(s)));
  }, [rows, filter, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = (rows || []).filter((l) => l.status === 'ACTIF');
  const late = (rows || []).filter((l) => Number(l.balance_due) > 0);
  const deposits = active.reduce((s, l) => s + Number(l.deposit_amount), 0);

  return (
    <div>
      <ImmoHeader
        title="Baux"
        subtitle={rows ? `${active.length} bail(baux) actif(s) · ${late.length} en retard · cautions détenues ${fcfa(deposits)}` : undefined}
        actions={<Button onClick={() => setParams({ nouveau: '1' })}><Plus className="mr-2 h-4 w-4" />Nouveau bail</Button>}
      />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)} className={cn('rounded-full border px-3 py-1 text-sm', filter === k ? 'border-blue-600 bg-blue-50 text-blue-700' : 'bg-white text-gray-600')}>
              {label} · {(rows || []).filter(pred[k]).length}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <Input className="pl-9" placeholder="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {!rows ? <Skeleton className="h-64 rounded-xl" /> : rows.length === 0 ? (
        <Empty title="Aucun bail" text="Créez un bail pour générer l'échéancier : les factures partiront ensuite toutes seules sur WhatsApp."
          action={<Button onClick={() => setParams({ nouveau: '1' })}><Plus className="mr-2 h-4 w-4" />Nouveau bail</Button>} />
      ) : (
        <div className="rounded-xl border bg-white shadow-sm overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Locataire</TableHead><TableHead>Lot</TableHead><TableHead className="text-right">Loyer</TableHead>
                <TableHead className="text-right">Caution</TableHead><TableHead>Début</TableHead><TableHead>Fin de période</TableHead>
                <TableHead className="text-right">Solde dû</TableHead><TableHead>Statut</TableHead><TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    <Link to={`/admin/immobilier/baux/${l.id}`} className="flex items-center gap-3 no-underline">
                      <Avatar name={l.tenant_name} />
                      <div><p className="font-medium text-gray-900 hover:underline">{l.tenant_name}</p><p className="text-xs text-gray-500">{l.reference}</p></div>
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{l.unit_ref} · {l.property_name}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(l.rent_amount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(l.deposit_amount)}</TableCell>
                  <TableCell className="whitespace-nowrap">{dateFr(l.start_date)}</TableCell>
                  <TableCell className="whitespace-nowrap">{dateFr(l.end_date)}{l.tacit_renewal && OPEN.includes(l.status) ? ' (tacite)' : ''}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{Number(l.balance_due) > 0 ? <span className="font-semibold text-red-600">{num(l.balance_due)}</span> : '—'}</TableCell>
                  <TableCell>
                    {Number(l.balance_due) > 0 ? <Pill tone="red">En retard · {l.days_late} j</Pill> : <StatusPill map={LEASE_STATUS} value={l.status} />}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {OPEN.includes(l.status) && <Button size="sm" variant="outline" onClick={() => setPayLease(l.id)}>Encaisser</Button>}
                    <Link to={`/admin/immobilier/baux/${l.id}`}><Button size="sm" variant="ghost">Détail</Button></Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <NewLeaseWizard
        open={wizardOpen}
        presetUnit={params.get('lot')}
        onClose={() => setParams({})}
        onCreated={load}
      />
      <EncaisserDialog leaseId={payLease} open={!!payLease} onOpenChange={(o) => !o && setPayLease(null)} onDone={load} />
    </div>
  );
}

// ── Assistant « Nouveau contrat de location » ───────────────────────────────
type Conditions = {
  start_date: string; duration_months: string; payment_day: string; frequency: 'MENSUEL' | 'TRIMESTRIEL'; rent_amount: string;
  charges_amount: string; deposit_months: string; agency_fees: string; vat_rate: string; lease_type: string; max_occupants: string;
  tacit_renewal: boolean; already_running: boolean; settled_until: string; notes: string; clauses: string;
};
type PreviewRow = { seq: number; label: string; due_date: string; amount_due: number; deposit: number };

const DEFAULT_CLAUSES = [
  "Sous-location et animaux interdits sans l'accord du bailleur",
  'Vente de drogue et d’alcool interdite',
  'Entretien (murs, toilettes) à la charge du locataire',
  'Eau, électricité et vidange à la charge du locataire',
].join('\n');

function NewLeaseWizard({ open, presetUnit, onClose, onCreated }: { open: boolean; presetUnit: string | null; onClose: () => void; onCreated: () => void }) {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [units, setUnits] = useState<Unit[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [unitId, setUnitId] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [tenantForm, setTenantForm] = useState<TenantForm | null>(null);
  const [c, setC] = useState<Conditions | null>(null);
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(1); setTenantId(''); setPreview(null); setC(null);
    Promise.all([immoGet<Unit[]>('/units'), immoGet<Tenant[]>('/tenants')])
      .then(([u, t]) => {
        const free = u.filter((x) => !x.lease_id && x.status !== 'TRAVAUX');
        setUnits(free); setTenants(t);
        setUnitId(presetUnit && free.some((x) => x.id === presetUnit) ? presetUnit : '');
      })
      .catch((e) => toast.error(errMsg(e)));
  }, [open, presetUnit]);

  const unit = units.find((u) => u.id === unitId);
  const tenant = tenants.find((t) => t.id === tenantId);
  const freeTenants = tenants.filter((t) => !t.lease_id || !OPEN.includes(t.lease_status || ''));

  const goConditions = () => {
    if (!unit || !tenant) return;
    if (!c) {
      const today = todayIso();
      setC({
        start_date: today, duration_months: '6', payment_day: String(Math.min(28, Number(today.slice(8, 10)))), frequency: 'MENSUEL',
        rent_amount: String(Math.round(Number(unit.rent_ref)) || ''), charges_amount: String(Math.round(Number(unit.charges_ref)) || 0),
        deposit_months: '2', agency_fees: '0', vat_rate: '0', lease_type: unit.type === 'LOCAL' || unit.type === 'MAGASIN' ? 'COMMERCIAL' : 'HABITATION',
        max_occupants: '', tacit_renewal: true, already_running: false, settled_until: today.slice(0, 8) + '01', notes: '', clauses: DEFAULT_CLAUSES,
      });
    }
    setStep(3);
  };

  const body = () => c && ({
    unit_id: unitId, tenant_id: tenantId, start_date: c.start_date, duration_months: Number(c.duration_months),
    payment_day: Number(c.payment_day), frequency: c.frequency, rent_amount: Number(c.rent_amount), charges_amount: Number(c.charges_amount || 0),
    deposit_months: Number(c.deposit_months || 0), agency_fees: Number(c.agency_fees || 0), vat_rate: Number(c.vat_rate || 0),
    lease_type: c.lease_type, max_occupants: c.max_occupants ? Number(c.max_occupants) : null, tacit_renewal: c.tacit_renewal,
    settled_until: c.already_running ? c.settled_until : undefined, notes: c.notes,
    clauses: c.clauses.split('\n').map((s) => s.trim()).filter(Boolean),
  });

  const goPreview = async () => {
    if (!c) return;
    if (!(Number(c.rent_amount) > 0)) return toast.error('Loyer mensuel obligatoire');
    setBusy(true);
    try {
      const r = await immoSend<{ installments: PreviewRow[] }>('POST', '/leases/preview', body());
      setPreview(r.installments);
      setStep(4);
    } catch (e: unknown) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const create = async () => {
    setBusy(true);
    try {
      const lease = await immoSend<Lease>('POST', '/leases', body());
      toast.success(`Bail ${lease.reference} créé`);
      onCreated();
      onClose();
      navigate(`/admin/immobilier/baux/${lease.id}`);
    } catch (e: unknown) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const setF = (k: keyof Conditions, v: string | boolean) => c && setC({ ...c, [k]: v } as Conditions);
  const total = preview?.reduce((s, i) => s + i.amount_due - i.deposit, 0) || 0;
  const today = todayIso();
  const settledCount = c?.already_running && preview ? preview.filter((i) => i.due_date < c.settled_until).length : 0;

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nouveau contrat de location</DialogTitle>
            <DialogDescription>Étape {step} sur 4 · {['Lot', 'Locataire', 'Conditions', 'Échéancier'][step - 1]}</DialogDescription>
          </DialogHeader>
          <div className="flex gap-1">{[1, 2, 3, 4].map((s) => <div key={s} className={cn('h-1.5 flex-1 rounded-full', s <= step ? 'bg-blue-600' : 'bg-gray-200')} />)}</div>

          {step === 1 && (
            <div className="space-y-2">
              {units.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucun lot libre. Ajoutez un lot dans « Biens et lots ».</p>}
              <div className="grid gap-2 sm:grid-cols-2">
                {units.map((u) => (
                  <button key={u.id} onClick={() => setUnitId(u.id)} className={cn('rounded-lg border p-3 text-left', unitId === u.id ? 'border-blue-600 bg-blue-50' : 'hover:bg-gray-50')}>
                    <p className="font-semibold">{u.reference} · {u.property_name}</p>
                    <p className="text-sm text-gray-500">{UNIT_TYPES[u.type]}{u.rooms != null ? ` · ${u.rooms} pièce(s)` : ''} · {fcfa(u.rent_ref)} / mois</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <Button variant="outline" onClick={() => setTenantForm({ ...emptyTenant })}><UserPlus className="mr-2 h-4 w-4" />Nouveau locataire</Button>
              <div className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
                {freeTenants.map((t) => (
                  <button key={t.id} onClick={() => setTenantId(t.id)} className={cn('flex items-center gap-3 rounded-lg border p-3 text-left', tenantId === t.id ? 'border-blue-600 bg-blue-50' : 'hover:bg-gray-50')}>
                    <Avatar name={t.full_name} />
                    <div><p className="font-medium">{t.full_name}</p><p className="text-xs text-gray-500">{t.phone}{t.id_number ? ` · ${t.id_type} enregistrée` : ''}</p></div>
                  </button>
                ))}
                {freeTenants.length === 0 && <p className="text-sm text-gray-500">Aucun locataire disponible : créez-en un.</p>}
              </div>
            </div>
          )}

          {step === 3 && c && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Début du contrat"><Input type="date" value={c.start_date} onChange={(e) => setF('start_date', e.target.value)} /></Field>
              <Field label="Durée (mois)"><Input inputMode="numeric" value={c.duration_months} onChange={(e) => setF('duration_months', e.target.value.replace(/\D/g, ''))} /></Field>
              <Field label="Paiement au plus tard le">
                <Select value={c.payment_day} onValueChange={(v) => setF('payment_day', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{Array.from({ length: 28 }, (_, i) => String(i + 1)).map((d) => <SelectItem key={d} value={d}>{d} du mois</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Loyer mensuel (FCFA)"><Input inputMode="numeric" value={c.rent_amount} onChange={(e) => setF('rent_amount', e.target.value.replace(/\D/g, ''))} /></Field>
              <Field label="Charges mensuelles (FCFA)"><Input inputMode="numeric" value={c.charges_amount} onChange={(e) => setF('charges_amount', e.target.value.replace(/\D/g, ''))} /></Field>
              <Field label="Caution (en mois de loyer)"><Input inputMode="decimal" value={c.deposit_months} onChange={(e) => setF('deposit_months', e.target.value)} /></Field>
              <Field label="Frais d'agence (FCFA)"><Input inputMode="numeric" value={c.agency_fees} onChange={(e) => setF('agency_fees', e.target.value.replace(/\D/g, ''))} /></Field>
              <Field label="Fréquence">
                <Select value={c.frequency} onValueChange={(v) => setF('frequency', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="MENSUEL">Mensuelle</SelectItem><SelectItem value="TRIMESTRIEL">Trimestrielle</SelectItem></SelectContent>
                </Select>
              </Field>
              <Field label="Type de bail">
                <Select value={c.lease_type} onValueChange={(v) => setF('lease_type', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="HABITATION">Habitation</SelectItem><SelectItem value="COMMERCIAL">Commercial</SelectItem><SelectItem value="MEUBLE">Meublé</SelectItem></SelectContent>
                </Select>
              </Field>
              <Field label="TVA (%)"><Input inputMode="decimal" value={c.vat_rate} onChange={(e) => setF('vat_rate', e.target.value)} /></Field>
              <Field label="Occupants maximum"><Input inputMode="numeric" value={c.max_occupants} onChange={(e) => setF('max_occupants', e.target.value.replace(/\D/g, ''))} /></Field>
              <label className="flex items-center gap-2 self-end rounded-lg border p-2.5 text-sm">
                <Switch checked={c.tacit_renewal} onCheckedChange={(v) => setF('tacit_renewal', v)} /> Renouvellement tacite
              </label>
              <div className="sm:col-span-3"><Field label="Clauses (une par ligne)"><Textarea rows={4} value={c.clauses} onChange={(e) => setF('clauses', e.target.value)} /></Field></div>
              {c.start_date < today && (
                <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 sm:col-span-3">
                  <label className="flex items-center gap-2 text-sm font-medium text-amber-900">
                    <Switch checked={c.already_running} onCheckedChange={(v) => setF('already_running', v)} />
                    Locataire déjà en place : les loyers passés ont déjà été réglés
                  </label>
                  {c.already_running && (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-amber-900">
                      Échéances réglées jusqu'au (exclu)
                      <Input type="date" className="w-44 bg-white" value={c.settled_until} onChange={(e) => setF('settled_until', e.target.value)} />
                      <span className="text-xs">Aucune facture ne sera envoyée pour ces échéances.</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 4 && preview && c && unit && tenant && (
            <div className="space-y-4">
              <div className="rounded-lg border bg-gray-50 p-3 text-sm space-y-1">
                <p><span className="text-gray-500">Lot :</span> <b>{unit.reference}</b> · {UNIT_TYPES[unit.type]} · {unit.property_name}</p>
                <p><span className="text-gray-500">Locataire :</span> <b>{tenant.full_name}</b> · {tenant.phone}</p>
                <p><span className="text-gray-500">Loyer et caution :</span> {fcfa(c.rent_amount)} / mois · caution {c.deposit_months} mois = {fcfa(Number(c.rent_amount) * Number(c.deposit_months || 0))}</p>
                <p><span className="text-gray-500">Durée :</span> {c.duration_months} mois{c.tacit_renewal ? ' renouvelable' : ''} · au plus tard le {c.payment_day}</p>
              </div>
              <div className="divide-y rounded-lg border">
                {preview.map((i) => (
                  <div key={i.seq} className={cn('flex items-center justify-between px-3 py-2 text-sm', c.already_running && i.due_date < c.settled_until && 'bg-gray-50 text-gray-400')}>
                    <div>
                      <p className="font-medium">{dateFr(i.due_date)}</p>
                      <p className="text-xs text-gray-500">{i.seq === 1 ? 'À la signature : caution + 1er loyer' : i.label}</p>
                    </div>
                    <span className="font-semibold tabular-nums">{num(i.amount_due)}</span>
                  </div>
                ))}
              </div>
              {settledCount > 0 && <p className="text-xs text-gray-500">{settledCount} échéance(s) grisée(s) marquée(s) comme déjà réglées.</p>}
              <div className="flex justify-between text-sm"><span>Total des loyers ({c.duration_months} mois)</span><b>{fcfa(total)}</b></div>
              <div className="flex justify-between text-sm"><span>Caution (remboursable)</span><b>{fcfa(preview[0]?.deposit || 0)}</b></div>
              {c.tacit_renewal && <p className="text-xs text-gray-500">Puis renouvellement tacite : les échéances suivantes sont ajoutées automatiquement.</p>}
            </div>
          )}

          <DialogFooter className="gap-2">
            {step > 1 && <Button variant="ghost" onClick={() => setStep(step - 1)}>Retour</Button>}
            {step === 1 && <Button disabled={!unitId} onClick={() => setStep(2)}>Continuer</Button>}
            {step === 2 && <Button disabled={!tenantId} onClick={goConditions}>Continuer</Button>}
            {step === 3 && <Button onClick={goPreview} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Voir l'échéancier</Button>}
            {step === 4 && <Button onClick={create} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Créer le bail</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <TenantDialog form={tenantForm} setForm={setTenantForm} onSaved={(t) => { setTenants((x) => [...x, t]); setTenantId(t.id); }} />
    </>
  );
}
