import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Building2, CircleDollarSign, Hourglass, Plus, RefreshCw, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { dateFr, fcfa, immoGet, INST_STATUS, METHOD_LABELS, num, remaining, type Installment, type PayMethod, errMsg } from '@/lib/immo';
import { Avatar, ImmoHeader, Kpi, StatusPill } from '@/components/immo/ImmoUi';
import EncaisserDialog from '@/components/immo/EncaisserDialog';

interface Dashboard {
  month: { expected: number; collected: number; collected_prev: number; remaining: number; next_due: string | null };
  occupancy: { properties: number; units: number; occupied: number; free: number; works: number };
  arrears: { total: number; buckets: Record<string, { amount: number; tenants: number }> };
  recent_payments: { id: string; amount: string; method: PayMethod; paid_at: string; full_name: string; unit_ref: string; property_name: string }[];
  upcoming: (Installment & { lease_id: string; full_name: string })[];
  series: { month: string; collected: number; expected: number }[];
  send_issues: { invoices: number; receipts: number };
  whatsapp: { connected: boolean; status: string };
}

const BUCKETS: [string, string][] = [['0-30', '0 à 30 jours'], ['31-60', '31 à 60 jours'], ['61-90', '61 à 90 jours'], ['90+', 'Plus de 90 jours']];
const MONTHS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];

export default function ImmoDashboard() {
  const [d, setD] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [payLease, setPayLease] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    immoGet<Dashboard>('/dashboard').then(setD).catch((e) => { setError(errMsg(e)); toast.error(errMsg(e)); });
  }, []);
  useEffect(load, [load]);

  const rate = d && d.month.expected ? Math.round((d.month.collected / d.month.expected) * 100) : 0;
  const evol = d && d.month.collected_prev ? Math.round(((d.month.collected - d.month.collected_prev) / d.month.collected_prev) * 100) : null;
  const occ = d && d.occupancy.units ? Math.round((d.occupancy.occupied / d.occupancy.units) * 100) : 0;
  const max = d ? Math.max(1, ...d.series.map((s) => Math.max(s.collected, s.expected))) : 1;

  return (
    <div>
      <ImmoHeader
        title="Immobilier"
        subtitle={d ? `Al Bouraq Construction · ${d.occupancy.properties} bien(s) · ${d.occupancy.units} lot(s)` : 'Al Bouraq Construction'}
        actions={
          <>
            <Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" />Actualiser</Button>
            <Link to="/admin/immobilier/baux?nouveau=1"><Button><Plus className="mr-2 h-4 w-4" />Nouveau bail</Button></Link>
          </>
        }
      />

      {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}

      {d && !d.whatsapp.connected && (
        <div className="mb-4 flex flex-col gap-2 rounded-xl border border-orange-200 bg-orange-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm text-orange-800">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            WhatsApp n'est pas connecté : les factures et les reçus ne partent pas aux locataires.
          </div>
          <Link to="/admin/whatsapp-notifs"><Button size="sm" variant="outline">Connecter WhatsApp</Button></Link>
        </div>
      )}
      {d && (d.send_issues.invoices > 0 || d.send_issues.receipts > 0) && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <span>{d.send_issues.invoices} facture(s) et {d.send_issues.receipts} reçu(s) n'ont pas pu être envoyés sur WhatsApp.</span>
          <Link to="/admin/immobilier/factures?echecs=1"><Button size="sm" variant="outline">Voir</Button></Link>
        </div>
      )}

      {!d ? (
        <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="Loyers attendus" value={fcfa(d.month.expected)} sub={d.month.next_due ? `Prochaine échéance le ${dateFr(d.month.next_due, { day: 'numeric', month: 'long' })}` : 'Ce mois-ci'} icon={<CircleDollarSign className="h-5 w-5" />} tone="blue" />
            <Kpi label="Encaissés" value={fcfa(d.month.collected)} tone="green" icon={<Wallet className="h-5 w-5" />}
              sub={<>{rate} % du mois{evol != null && <span className={evol >= 0 ? 'text-emerald-700' : 'text-red-600'}> · {evol >= 0 ? '↗' : '↘'} {Math.abs(evol)} % vs mois précédent</span>}</>} />
            <Kpi label="Reste à encaisser" value={fcfa(d.month.remaining)} tone="orange" icon={<Hourglass className="h-5 w-5" />} sub="Échéances du mois non réglées" />
            <Kpi label="Occupation" value={`${occ} %`} tone="violet" icon={<Building2 className="h-5 w-5" />} sub={`${d.occupancy.occupied} lots sur ${d.occupancy.units} · ${d.occupancy.free} libre(s) · ${d.occupancy.works} en travaux`} />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <div className="rounded-xl border bg-white p-5 shadow-sm lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-gray-900">Loyers encaissés · 6 derniers mois</h2>
                <span className="text-xs text-gray-500"><span className="mr-1 inline-block h-2 w-2 rounded-full bg-blue-600" />encaissé <span className="ml-2 mr-1 inline-block h-2 w-2 rounded-full bg-gray-300" />attendu</span>
              </div>
              <div className="mt-6 flex h-48 items-end gap-3">
                {d.series.map((s) => (
                  <div key={s.month} className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[11px] text-gray-500 tabular-nums">{s.collected ? `${num(s.collected / 1000)} k` : ''}</span>
                    <div className="relative flex h-36 w-full items-end justify-center">
                      <div className="absolute bottom-0 w-full max-w-[44px] rounded-t bg-gray-200" style={{ height: `${(s.expected / max) * 100}%` }} title={`Attendu ${fcfa(s.expected)}`} />
                      <div className="relative w-full max-w-[44px] rounded-t bg-blue-600" style={{ height: `${(s.collected / max) * 100}%` }} title={`Encaissé ${fcfa(s.collected)}`} />
                    </div>
                    <span className="text-xs text-gray-600">{MONTHS[Number(s.month.slice(5, 7)) - 1]}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-gray-900">Impayés par ancienneté</h2>
                <Link to="/admin/immobilier/impayes"><Button size="sm" variant="outline">Relancer</Button></Link>
              </div>
              <p className="mt-1 text-2xl font-bold text-red-600">{fcfa(d.arrears.total)}</p>
              <div className="mt-4 space-y-3">
                {BUCKETS.map(([k, label]) => {
                  const b = d.arrears.buckets[k];
                  return (
                    <div key={k} className="flex items-center justify-between text-sm">
                      <span className="text-gray-700">{label} <span className="text-gray-400">· {b.tenants ? `${b.tenants} locataire(s)` : 'aucun'}</span></span>
                      <span className={b.amount ? 'font-semibold text-red-600 tabular-nums' : 'text-gray-400 tabular-nums'}>{fcfa(b.amount)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <h2 className="font-semibold text-gray-900">Échéances des 30 prochains jours et retards</h2>
              <div className="mt-3 divide-y">
                {d.upcoming.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Rien à encaisser pour le moment.</p>}
                {d.upcoming.map((i) => (
                  <div key={i.id} className="flex items-center gap-3 py-3">
                    <Avatar name={i.full_name} />
                    <div className="min-w-0 flex-1">
                      <Link to={`/admin/immobilier/baux/${i.lease_id}`} className="font-medium text-gray-900 hover:underline">{i.full_name}</Link>
                      <p className="truncate text-xs text-gray-500">Lot {i.unit_ref} · {i.label} · {dateFr(i.due_date)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold tabular-nums">{fcfa(remaining(i))}</p>
                      <StatusPill map={INST_STATUS} value={i.status} />
                    </div>
                    <Button size="sm" variant="outline" onClick={() => setPayLease(i.lease_id)}>Encaisser</Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-gray-900">Derniers encaissements</h2>
                <Link to="/admin/immobilier/factures?onglet=recus" className="text-sm text-blue-700">Tout voir</Link>
              </div>
              <div className="mt-3 divide-y">
                {d.recent_payments.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucun encaissement pour le moment.</p>}
                {d.recent_payments.map((p) => (
                  <div key={p.id} className="flex items-center gap-3 py-3">
                    <Avatar name={p.full_name} />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-gray-900">{p.full_name}</p>
                      <p className="truncate text-xs text-gray-500">Lot {p.unit_ref} · {dateFr(p.paid_at, { day: 'numeric', month: 'short' })} · {METHOD_LABELS[p.method]}</p>
                    </div>
                    <span className="font-semibold text-emerald-700 tabular-nums">+{num(p.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      <EncaisserDialog leaseId={payLease} open={!!payLease} onOpenChange={(o) => !o && setPayLease(null)} onDone={load} />
    </div>
  );
}
