import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, ChevronRight, Droplets, FileDown, HandCoins, Loader2, Phone, Search, Send, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { dateFr, errMsg, fcfa, immoGet, METHOD_LABELS, openImmoPdf, type Lease, type PayMethod } from '@/lib/immo';
import EncaisserDialog from '@/components/immo/EncaisserDialog';
import RelanceDialog from '@/components/immo/RelanceDialog';
import { Card, CardTitle, Muted, PageTitle } from './PatronLayout';

type Dashboard = {
  month: { expected: number; collected: number; collected_prev: number; remaining: number; next_due: string | null };
  occupancy: { properties: number; units: number; occupied: number; free: number; works: number };
  arrears: { total: number; buckets: Record<string, { amount: number; tenants: number }> };
  recent_payments: { id: string; receipt_number: string; amount: string; method: PayMethod; paid_at: string; full_name: string; unit_ref: string; property_name: string }[];
};
type Arrear = {
  id: string; label: string; due_date: string; remaining: string; days_late: number; lease_id: string;
  tenant_name: string; tenant_phone: string; unit_ref: string; property_name: string; reminders_count: string; last_reminder_at: string | null;
};

const TABS = [
  { key: 'apercu', label: 'Aperçu' },
  { key: 'locataires', label: 'Locataires' },
  { key: 'impayes', label: 'Impayés' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export default function PatronImmo() {
  const [tab, setTab] = useState<Tab>(window.location.hash === '#impayes' ? 'impayes' : 'apercu');
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [leases, setLeases] = useState<Lease[] | null>(null);
  const [arrears, setArrears] = useState<Arrear[] | null>(null);
  const [search, setSearch] = useState('');
  const [payLease, setPayLease] = useState<string | null>(null);
  const [remind, setRemind] = useState<Arrear | null>(null);

  const load = useCallback(() => {
    immoGet<Dashboard>('/dashboard').then(setDash).catch((e) => toast.error(errMsg(e)));
    immoGet<Lease[]>('/leases').then(setLeases).catch(() => setLeases([]));
    immoGet<Arrear[]>('/arrears').then(setArrears).catch(() => setArrears([]));
  }, []);
  useEffect(() => { load(); }, [load]);

  const openLeases = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (leases || [])
      .filter((l) => ['ACTIF', 'PREAVIS', 'EN_PAUSE'].includes(l.status))
      .filter((l) => !s || [l.tenant_name, l.unit_ref, l.property_name, l.tenant_phone].some((x) => x?.toLowerCase().includes(s)))
      .sort((a, b) => Number(b.balance_due || 0) - Number(a.balance_due || 0) || (a.tenant_name || '').localeCompare(b.tenant_name || ''));
  }, [leases, search]);

  const rate = dash && dash.month.expected > 0 ? Math.round((dash.month.collected / dash.month.expected) * 100) : null;
  const month = new Date().toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' });

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title="Immobilier" subtitle="Al Bouraq Construction" />
      <div className="flex rounded-xl border border-[#E4E7EC] bg-white p-1">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={cn('flex-1 rounded-lg py-1.5 text-sm font-semibold', tab === t.key ? 'bg-[#EAF1FE] text-[#0B57D0]' : 'text-[#5B6472]')}>
            {t.label}{t.key === 'impayes' && arrears && arrears.length > 0 ? ` · ${arrears.length}` : ''}
          </button>
        ))}
      </div>

      {tab === 'apercu' && (!dash ? <Spinner /> : (
        <>
          <Card>
            <CardTitle icon={Wallet} tone="gold" title={`Loyers de ${month}`} />
            <div className="grid grid-cols-2 gap-2">
              <div><Muted>Attendus</Muted><p className="m-0 text-lg font-bold">{fcfa(dash.month.expected)}</p></div>
              <div><Muted>Encaissés</Muted><p className="m-0 text-lg font-bold text-[#15803D]">{fcfa(dash.month.collected)}</p></div>
            </div>
            {rate !== null && <div className="h-2 overflow-hidden rounded-full bg-[#F2F4F7]"><div className="h-full rounded-full bg-[#15803D]" style={{ width: `${Math.min(rate, 100)}%` }} /></div>}
            <Muted>
              {rate !== null ? `${rate} % du mois · ` : ''}reste {fcfa(dash.month.remaining)}
              {dash.month.next_due ? ` · prochaine échéance le ${dateFr(dash.month.next_due, { day: 'numeric', month: 'short' })}` : ''}
            </Muted>
          </Card>

          <Link to="/patron/immobilier/charges" className="no-underline">
            <Card className="flex-row items-center gap-3 p-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E0F2FE] text-[#0369A1]"><Droplets className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1"><p className="m-0 text-sm font-semibold text-[#101828]">Eau et électricité</p><Muted>Répartir une facture SDE ou Senelec par personne</Muted></div>
              <ChevronRight className="h-4 w-4 text-[#98A2B3]" />
            </Card>
          </Link>

          <div className="grid grid-cols-2 gap-3">
            <Card className="gap-1 p-3">
              <Muted>Occupation</Muted>
              <span className="text-lg font-bold">{dash.occupancy.units ? Math.round((dash.occupancy.occupied / dash.occupancy.units) * 100) : 0} %</span>
              <Muted>{dash.occupancy.occupied} lots sur {dash.occupancy.units} · {dash.occupancy.free} libre{dash.occupancy.free > 1 ? 's' : ''}</Muted>
            </Card>
            <button onClick={() => setTab('impayes')} className="text-left">
              <Card className="h-full gap-1 p-3">
                <Muted>Impayés</Muted>
                <span className="text-lg font-bold text-[#B42318]">{fcfa(dash.arrears.total)}</span>
                <Muted>{arrears?.length || 0} échéance{(arrears?.length || 0) > 1 ? 's' : ''} en retard</Muted>
              </Card>
            </button>
          </div>

          <Card>
            <CardTitle icon={HandCoins} tone="red" title="Impayés par ancienneté" />
            {Object.entries(dash.arrears.buckets).map(([k, b]) => (
              <div key={k} className="flex items-center justify-between text-sm">
                <span className="text-[#475467]">{k === '90+' ? 'Plus de 90 jours' : `${k.replace('-', ' à ')} jours`} <span className="text-xs text-[#98A2B3]">· {b.tenants} locataire{b.tenants > 1 ? 's' : ''}</span></span>
                <span className={cn('font-semibold tabular-nums', b.amount > 0 ? 'text-[#B42318]' : 'text-[#98A2B3]')}>{fcfa(b.amount)}</span>
              </div>
            ))}
          </Card>

          <Card className="gap-0 p-0">
            <div className="p-4 pb-2"><CardTitle icon={Building2} tone="green" title="Derniers encaissements" /></div>
            {dash.recent_payments.length === 0 && <p className="px-4 pb-4 text-sm text-[#5B6472]">Aucun encaissement.</p>}
            {dash.recent_payments.map((p) => (
              <button key={p.id} onClick={() => openImmoPdf(`/payments/${p.id}/receipt.pdf`).catch((e) => toast.error(errMsg(e)))}
                className="flex w-full items-center gap-3 border-t border-[#F2F4F7] px-4 py-3 text-left">
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-sm font-semibold">{p.full_name}</p>
                  <Muted>Lot {p.unit_ref} · {dateFr(p.paid_at, { day: 'numeric', month: 'short' })} · {METHOD_LABELS[p.method] || p.method}</Muted>
                </div>
                <span className="text-sm font-semibold text-[#15803D]">+{fcfa(p.amount)}</span>
                <FileDown className="h-4 w-4 text-[#98A2B3]" />
              </button>
            ))}
          </Card>
        </>
      ))}

      {tab === 'locataires' && (!leases ? <Spinner /> : (
        <>
          <label className="flex items-center gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3 py-2">
            <Search className="h-4 w-4 text-[#98A2B3]" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nom, lot, téléphone…" className="flex-1 bg-transparent text-sm outline-none" />
          </label>
          <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
            {openLeases.length === 0 && <p className="p-6 text-center text-sm text-[#5B6472]">Aucun locataire.</p>}
            {openLeases.map((l, i) => {
              const due = Number(l.balance_due || 0);
              return (
                <Link key={l.id} to={`/patron/immobilier/bail/${l.id}`} className={cn('flex items-center gap-3 px-4 py-3 text-[#101828] no-underline', i && 'border-t border-[#F2F4F7]')}>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-sm font-semibold">{l.tenant_name}</p>
                    <Muted>Lot {l.unit_ref} · {l.property_name} · {fcfa(l.rent_amount)}/mois</Muted>
                  </div>
                  {due > 0
                    ? <span className="text-right text-xs font-semibold text-[#B42318]">{fcfa(due)}<br /><span className="font-normal">{l.days_late} j de retard</span></span>
                    : <span className="text-xs font-semibold text-[#15803D]">À jour</span>}
                  <ChevronRight className="h-4 w-4 text-[#98A2B3]" />
                </Link>
              );
            })}
          </div>
        </>
      ))}

      {tab === 'impayes' && (!arrears ? <Spinner /> : arrears.length === 0 ? (
        <Card><p className="m-0 text-center text-sm text-[#15803D]">Aucun impayé. Tous les locataires sont à jour.</p></Card>
      ) : arrears.map((a) => (
        <Card key={a.id} className="gap-2">
          <div className="flex items-start justify-between gap-2">
            <Link to={`/patron/immobilier/bail/${a.lease_id}`} className="min-w-0 text-[#101828] no-underline">
              <p className="m-0 truncate text-sm font-semibold">{a.tenant_name}</p>
              <Muted>Lot {a.unit_ref} · {a.property_name}</Muted>
            </Link>
            <div className="text-right">
              <p className="m-0 font-bold text-[#B42318]">{fcfa(a.remaining)}</p>
              <Muted>{a.days_late} jour{a.days_late > 1 ? 's' : ''}</Muted>
            </div>
          </div>
          <Muted>
            {a.label} · {Number(a.reminders_count) > 0 ? `relancé ${a.reminders_count} fois, dernière ${dateFr(a.last_reminder_at, { day: 'numeric', month: 'short' })}` : 'jamais relancé'}
          </Muted>
          <div className="flex gap-2">
            <a href={`tel:${a.tenant_phone.replace(/\s/g, '')}`} aria-label="Appeler" className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4E7EC] text-[#475467]"><Phone className="h-4 w-4" /></a>
            <button onClick={() => setRemind(a)} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] text-sm font-semibold text-[#0B57D0]"><Send className="h-4 w-4" /> Relancer</button>
            <button onClick={() => setPayLease(a.lease_id)} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0B57D0] text-sm font-semibold text-white"><Wallet className="h-4 w-4" /> Encaisser</button>
          </div>
        </Card>
      )))}

      <EncaisserDialog leaseId={payLease} open={!!payLease} onOpenChange={(o) => !o && setPayLease(null)} onDone={load} />
      <RelanceDialog installmentId={remind?.id || null} tenantName={remind?.tenant_name} open={!!remind} onOpenChange={(o) => !o && setRemind(null)} onDone={load} />
    </div>
  );
}

export const Spinner = () => <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
