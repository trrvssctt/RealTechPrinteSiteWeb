import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Check, ChevronRight, Droplets, FileDown, Loader2, Minus, Plus, Undo2, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  CHARGE_KINDS, CHARGE_STATUS, METHOD_LABELS, dateFr, errMsg, fcfa, floorLabel, immoGet, immoSend, num, openImmoPdf, splitCharge,
  UNIT_TYPES, type ChargeBill, type ChargeKind, type ChargePrefill, type ChargeShare, type PayMethod, type Property,
} from '@/lib/immo';
import { Card, Muted, PageTitle } from './PatronLayout';

const KIND_ICON = { EAU: Droplets, ELECTRICITE: Zap };
const KIND_TONE = { EAU: 'bg-[#E0F2FE] text-[#0369A1]', ELECTRICITE: 'bg-[#FEF3C7] text-[#B45309]' };
const STATUS_TONE = { EMISE: 'bg-[#FFEDD5] text-[#C2410C]', PAYEE: 'bg-[#DCFCE7] text-[#15803D]', ANNULEE: 'bg-[#F2F4F7] text-[#475467]' };
const pdf = (s: Pick<ChargeShare, 'id'>) => openImmoPdf(`/charge-shares/${s.id}/invoice.pdf`).catch((e) => toast.error(errMsg(e)));
const unitText = (s: { unit_type?: string; floor?: string | null; unit_ref?: string }) =>
  [UNIT_TYPES[s.unit_type || ''] || s.unit_type, floorLabel(s.floor), s.unit_ref ? `lot ${s.unit_ref}` : ''].filter(Boolean).join(' · ');

function Spinner() { return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>; }

// ─── Liste des factures d'eau / électricité ──────────────────────────────────
export default function PatronCharges() {
  const [list, setList] = useState<ChargeBill[] | null>(null);
  const [kind, setKind] = useState<'' | ChargeKind>('');
  useEffect(() => {
    immoGet<ChargeBill[]>(`/charges${kind ? `?kind=${kind}` : ''}`).then(setList).catch((e) => { toast.error(errMsg(e)); setList([]); });
  }, [kind]);

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title="Eau et électricité" subtitle="Factures du compteur réparties par personne" />
      <Link to="/patron/immobilier/charges/nouvelle" className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0B57D0] font-semibold text-white no-underline">
        <Plus className="h-4 w-4" />Nouvelle facture à répartir
      </Link>
      <div className="flex rounded-xl border bg-white p-1">
        {([['', 'Toutes'], ['EAU', 'Eau'], ['ELECTRICITE', 'Électricité']] as const).map(([k, l]) => (
          <button key={k || 'all'} onClick={() => setKind(k)} className={cn('flex-1 rounded-lg py-2 text-xs font-semibold', kind === k ? 'bg-[#EAF1FE] text-[#0B57D0]' : 'text-[#5B6472]')}>{l}</button>
        ))}
      </div>
      {!list ? <Spinner /> : list.length === 0 ? <Card><Muted>Aucune facture pour le moment.</Muted></Card> : (
        <Card className="gap-0 p-0">
          {list.map((b) => {
            const Icon = KIND_ICON[b.kind];
            return (
              <Link key={b.id} to={`/patron/immobilier/charges/${b.id}`} className={cn('flex items-center gap-3 border-b border-[#F2F4F7] px-4 py-3 text-[#101828] no-underline last:border-0', b.status === 'ANNULEE' && 'opacity-60')}>
                <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', KIND_TONE[b.kind])}><Icon className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-sm font-semibold first-letter:uppercase">{b.label}</p>
                  <Muted>{b.property_name} · {b.shares_count} logement(s) · {b.status === 'ANNULEE' ? 'annulée' : `${b.paid_count}/${b.shares_count} payé(s)`}</Muted>
                </div>
                <div className="text-right"><p className="m-0 text-sm font-bold">{num(b.total_amount)}</p><Muted>FCFA</Muted></div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[#98A2B3]" />
              </Link>
            );
          })}
        </Card>
      )}
    </div>
  );
}

// ─── Nouvelle facture : saisie de la facture du compteur et des personnes ────
const prevMonth = () => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Dakar' }));
  d.setDate(1); d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const monthEnd = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
const inDays = (n: number) => { const d = new Date(Date.now() + n * 86400000); return d.toLocaleDateString('en-CA', { timeZone: 'Africa/Dakar' }); };

function Stepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center rounded-lg border bg-white">
      <button type="button" aria-label="Moins" onClick={() => onChange(Math.max(0, value - 1))} className="flex h-9 w-9 items-center justify-center"><Minus className="h-4 w-4" /></button>
      <span className="w-7 text-center text-sm font-bold tabular-nums">{value}</span>
      <button type="button" aria-label="Plus" onClick={() => onChange(Math.min(100, value + 1))} className="flex h-9 w-9 items-center justify-center"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

export function PatronChargeNew() {
  const nav = useNavigate();
  const [props, setProps] = useState<Property[] | null>(null);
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

  useEffect(() => {
    immoGet<Property[]>('/properties').then((l) => { setProps(l); if (l.length === 1) setPropertyId(l[0].id); }).catch((e) => toast.error(errMsg(e)));
  }, []);
  useEffect(() => {
    if (!propertyId) return;
    setPre(null);
    immoGet<ChargePrefill>(`/charges/prefill/${propertyId}`).then((p) => {
      setPre(p);
      setPersons(Object.fromEntries(p.leases.map((l) => [l.lease_id, Number(l.persons) || 1])));
    }).catch((e) => toast.error(errMsg(e)));
  }, [propertyId]);
  useEffect(() => { setOther(pre?.last.find((l) => l.kind === kind)?.other_persons || 0); }, [pre, kind]);

  const leases = pre?.leases || [];
  const calc = useMemo(() => splitCharge(Number(total) || 0, leases.map((l) => persons[l.lease_id] || 0), other), [total, leases, persons, other]);
  const billed = calc.amounts.reduce((s, a) => s + a, 0);

  const save = async () => {
    if (!(Number(total) > 0)) return toast.error('Saisissez le montant de la facture du compteur');
    if (!leases.some((l) => persons[l.lease_id] > 0)) return toast.error('Indiquez le nombre de personnes d\'au moins un logement');
    setBusy(true);
    try {
      const b = await immoSend<ChargeBill>('POST', '/charges', {
        property_id: propertyId, kind, period_start: `${month}-01`, period_end: monthEnd(month), total_amount: Number(total),
        provider_ref: ref, due_date: due, other_persons: other,
        shares: leases.map((l) => ({ lease_id: l.lease_id, persons: persons[l.lease_id] || 0 })),
      });
      toast.success(`${b.shares?.length || 0} facture(s) créée(s)`);
      nav(`/patron/immobilier/charges/${b.id}`, { replace: true });
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const input = 'h-11 w-full min-w-0 rounded-xl border border-[#D0D5DD] bg-white px-3 text-[15px]';
  return (
    <div className="flex flex-col gap-3 pb-4">
      <PageTitle title="Nouvelle facture" subtitle="La facture du compteur est divisée par le nombre de personnes" />
      <Card>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(CHARGE_KINDS) as ChargeKind[]).map((k) => {
            const Icon = KIND_ICON[k];
            return (
              <button key={k} onClick={() => setKind(k)} className={cn('flex h-11 items-center justify-center gap-2 rounded-xl border text-sm font-semibold', kind === k ? 'border-[#0B57D0] bg-[#EAF1FE] text-[#0B57D0]' : 'bg-white text-[#344054]')}>
                <Icon className="h-4 w-4" />{CHARGE_KINDS[k]}
              </button>
            );
          })}
        </div>
        <label className="text-sm font-semibold">Bien</label>
        <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className={input}>
          <option value="">{props ? 'Choisir un immeuble…' : 'Chargement…'}</option>
          {(props || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0"><label className="text-sm font-semibold">Mois</label><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={input} /></div>
          <div className="min-w-0"><label className="text-sm font-semibold">À payer avant</label><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={input} /></div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0"><label className="text-sm font-semibold">Montant total (FCFA)</label><input inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value.replace(/[^\d]/g, ''))} placeholder="60000" className={input} /></div>
          <div className="min-w-0"><label className="text-sm font-semibold">N° facture {kind === 'EAU' ? 'SDE' : 'Senelec'}</label><input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Facultatif" className={input} /></div>
        </div>
      </Card>

      {propertyId && (!pre ? <Spinner /> : (
        <>
          <Card className="gap-0 p-0">
            <div className="px-4 pb-2 pt-3"><span className="text-sm font-semibold">Personnes par logement</span><br /><Muted>Mettez 0 pour ne pas facturer un logement.</Muted></div>
            {leases.length === 0 && <p className="px-4 pb-4 text-sm text-[#5B6472]">Aucun bail en cours dans ce bien.</p>}
            {leases.map((l, i) => (
              <div key={l.lease_id} className={cn('flex items-center gap-3 border-t border-[#F2F4F7] px-4 py-2.5', !persons[l.lease_id] && 'opacity-50')}>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-sm font-semibold">{l.tenant_name}</p>
                  <Muted>{unitText(l)}</Muted>
                  {calc.amounts[i] > 0 && <p className="m-0 text-xs font-semibold text-[#0B57D0]">{fcfa(calc.amounts[i])}</p>}
                </div>
                <Stepper value={persons[l.lease_id] || 0} onChange={(n) => setPersons((p) => ({ ...p, [l.lease_id]: n }))} />
              </div>
            ))}
            <div className="flex items-center gap-3 border-t border-[#F2F4F7] bg-[#F9FAFB] px-4 py-2.5">
              <div className="min-w-0 flex-1"><p className="m-0 text-sm font-semibold">Autres personnes non facturées</p><Muted>Gardien, propriétaire, parties communes…</Muted></div>
              <Stepper value={other} onChange={setOther} />
            </div>
          </Card>
          <Card className="bg-gradient-to-br from-[#0B57D0] to-[#1E3A8A] text-white">
            <span className="text-xs text-blue-100">Part par personne</span>
            <span className="text-3xl font-bold">{fcfa(calc.perPerson)}</span>
            <span className="text-xs text-blue-100">
              {num(Number(total) || 0)} FCFA ÷ {calc.personsTotal} personne(s) · facturé aux locataires : {num(billed)} FCFA
            </span>
          </Card>
          <button disabled={busy || !leases.length} onClick={save} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#15803D] font-semibold text-white disabled:opacity-60">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}Créer les factures
          </button>
        </>
      ))}
    </div>
  );
}

// ─── Détail : une facture par logement, export PDF et paiement ───────────────
export function PatronChargeDetail() {
  const { id } = useParams();
  const [b, setB] = useState<ChargeBill | null>(null);
  const [paying, setPaying] = useState<ChargeShare | null>(null);
  const [method, setMethod] = useState<PayMethod>('CASH');
  const [busy, setBusy] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState('');

  const load = useCallback(() => { immoGet<ChargeBill>(`/charges/${id}`).then(setB).catch((e) => toast.error(errMsg(e))); }, [id]);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); setPaying(null); setCancel(false); load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  if (!b) return <Spinner />;
  const shares = b.shares || [];
  const paid = shares.filter((s) => s.status === 'PAYEE');
  const Icon = KIND_ICON[b.kind];

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title={b.label} subtitle={`${b.property_name}${b.provider_ref ? ` · facture ${b.kind === 'EAU' ? 'SDE' : 'Senelec'} n° ${b.provider_ref}` : ''}`} />
      {b.status === 'ANNULEE' && <div className="rounded-xl border border-[#FDA29B] bg-[#FEF3F2] p-3 text-sm text-[#B42318]">Facture annulée : {b.cancel_reason}</div>}
      <Card>
        <div className="flex items-center gap-3">
          <div className={cn('flex h-10 w-10 items-center justify-center rounded-xl', KIND_TONE[b.kind])}><Icon className="h-5 w-5" /></div>
          <div className="flex-1"><Muted>Facture du compteur</Muted><p className="m-0 text-xl font-bold">{fcfa(b.total_amount)}</p></div>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#F2F4F7] p-2"><p className="m-0 font-bold">{b.persons_total}</p><Muted>personnes</Muted></div>
          <div className="rounded-xl bg-[#EAF1FE] p-2"><p className="m-0 font-bold text-[#0B57D0]">{num(b.per_person)}</p><Muted>par personne</Muted></div>
          <div className="rounded-xl bg-[#DCFCE7] p-2"><p className="m-0 font-bold text-[#15803D]">{paid.length}/{shares.length}</p><Muted>payé(s)</Muted></div>
        </div>
        <Muted>À payer avant le {dateFr(b.due_date)}{b.other_persons ? ` · ${b.other_persons} personne(s) non facturée(s)` : ''}</Muted>
      </Card>

      <Card className="gap-0 p-0">
        {shares.map((s) => (
          <div key={s.id} className="border-b border-[#F2F4F7] px-4 py-3 last:border-0">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-sm font-semibold">{s.tenant_name}</p>
                <Muted>{unitText(s)}</Muted>
                <p className="m-0 text-xs text-[#5B6472]">{s.invoice_number} · {s.persons} pers. × {num(b.per_person)}</p>
              </div>
              <div className="text-right">
                <p className="m-0 text-sm font-bold">{num(s.amount)}</p>
                <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', STATUS_TONE[s.status])}>{CHARGE_STATUS[s.status][0]}</span>
              </div>
            </div>
            <div className="mt-2 flex gap-2">
              <button onClick={() => pdf(s)} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold text-[#0B57D0]"><FileDown className="h-4 w-4" />PDF / Partager</button>
              {s.status === 'EMISE' && <button onClick={() => { setMethod('CASH'); setPaying(s); }} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#15803D] text-xs font-semibold text-white"><Check className="h-4 w-4" />Payée</button>}
              {s.status === 'PAYEE' && (
                <button disabled={busy} onClick={() => act(() => immoSend('POST', `/charge-shares/${s.id}/unpay`), 'Paiement retiré')} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold text-[#5B6472]">
                  <Undo2 className="h-4 w-4" />Payée le {dateFr(s.paid_at, { day: 'numeric', month: 'short' })}
                </button>
              )}
            </div>
          </div>
        ))}
      </Card>
      {b.status === 'EMISE' && <button onClick={() => setCancel(true)} className="text-sm font-semibold text-[#B42318]">Annuler cette facture</button>}

      {(paying || cancel) && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4" onClick={() => { setPaying(null); setCancel(false); }}>
          <div className="flex w-full max-w-md flex-col gap-3 rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            {paying ? (
              <>
                <p className="m-0 font-semibold">{paying.tenant_name} : {fcfa(paying.amount)}</p>
                <span className="text-sm text-[#5B6472]">Mode de paiement</span>
                <div className="flex flex-wrap gap-1.5">
                  {(['CASH', 'WAVE', 'ORANGE_MONEY', 'TRANSFER', 'AUTRE'] as PayMethod[]).map((m) => (
                    <button key={m} onClick={() => setMethod(m)} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold', method === m ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'bg-white')}>{METHOD_LABELS[m]}</button>
                  ))}
                </div>
                <button disabled={busy} onClick={() => act(() => immoSend('POST', `/charge-shares/${paying.id}/pay`, { method }), 'Facture marquée payée')} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#15803D] font-semibold text-white">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}Confirmer le paiement
                </button>
              </>
            ) : (
              <>
                <p className="m-0 font-semibold">Annuler « {b.label} » ?</p>
                <span className="text-sm text-[#5B6472]">Les {shares.length} factures des locataires seront annulées.</span>
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motif (montant erroné, doublon…)" className="min-h-[80px] rounded-xl border p-3 text-[15px]" />
                <button disabled={busy || reason.trim().length < 5} onClick={() => act(() => immoSend('POST', `/charges/${b.id}/cancel`, { reason }), 'Facture annulée')} className="h-12 rounded-xl bg-[#B42318] font-semibold text-white disabled:opacity-50">Annuler la facture</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
