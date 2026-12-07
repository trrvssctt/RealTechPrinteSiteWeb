import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, CalendarClock, Clock, RefreshCw, UserCheck, UserPlus, Users, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { errMsg, fcfa, dateFr } from '@/lib/immo';
import { rhGet, monthLabel, RUN_STATUS, type Company } from '@/lib/rh';
import { CompanySwitch, CompanyTag, Kpi, RhHeader, StatusPill, companyQuery, useCompany } from '@/components/rh/RhUi';

interface Dash {
  today: { total: number; present: number; late: number; absent: number; not_clocked: number; leave: number };
  hours: string;
  pending: { total: number; leave: number; justification: number; overtime: number; advance: number; depense: number };
  expiring: { id: string; reference: string; contract_type: string; end_date: string; employee_id: string; first_name: string; last_name: string; days_left: number }[];
  payroll: { company: Company; period: string; status: string; totals: { net?: number; employees?: number } }[];
  headcount: { employees: number; base_total: number };
  next_payroll: { period: string; pay_day: string; done: boolean };
  settings_validated: boolean;
}

export default function RhDashboard() {
  const [company, setCompany] = useCompany();
  const [d, setD] = useState<Dash | null>(null);

  const load = useCallback(() => {
    rhGet<Dash>(`/dashboard${companyQuery(company)}`).then(setD).catch((e) => toast.error(errMsg(e)));
  }, [company]);
  useEffect(load, [load]);

  return (
    <div>
      <RhHeader
        title="Ressources humaines"
        subtitle={d ? `${d.headcount.employees} employé(s) actif(s) · horaires ${d.hours}` : 'RealTech Print et Al Bouraq Construction'}
        badge={d?.pending.total}
        actions={
          <>
            <CompanySwitch value={company} onChange={setCompany} />
            <Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" />Actualiser</Button>
            <Link to="/admin/rh/employes?nouveau=1"><Button><UserPlus className="mr-2 h-4 w-4" />Nouvel employé</Button></Link>
          </>
        }
      />

      {d && !d.settings_validated && (
        <div className="mb-4 flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm text-amber-800">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            Les taux de cotisation et le barème d'impôt n'ont pas encore été validés par un comptable. Vérifiez-les avant la première paie.
          </div>
          <Link to="/admin/rh/parametres"><Button size="sm" variant="outline">Voir les paramètres</Button></Link>
        </div>
      )}

      {!d ? (
        <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="Présents aujourd'hui" value={`${d.today.present} / ${d.today.total}`} tone="green" icon={<UserCheck className="h-5 w-5" />}
              sub={`${d.today.late} en retard · ${d.today.leave} en congé · ${d.today.absent + d.today.not_clocked} non pointé(s)`} />
            <Kpi label="Demandes à valider" value={d.pending.total} tone={d.pending.total ? 'orange' : 'ink'} icon={<Clock className="h-5 w-5" />}
              sub={`${d.pending.leave} congé(s) · ${d.pending.justification} justif. · ${d.pending.overtime} h. sup · ${d.pending.advance} avance(s)`} />
            <Kpi label="Masse salariale de base" value={fcfa(d.headcount.base_total)} tone="blue" icon={<Wallet className="h-5 w-5" />} sub={`${d.headcount.employees} contrat(s) actif(s), hors primes et charges`} />
            <Kpi label={`Paie de ${monthLabel(d.next_payroll.period)}`} value={d.next_payroll.done ? 'Payée' : 'À faire'} tone={d.next_payroll.done ? 'green' : 'violet'}
              icon={<CalendarClock className="h-5 w-5" />} sub={`Versement prévu le ${dateFr(d.next_payroll.pay_day, { day: 'numeric', month: 'long' })}`} />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-gray-900">Pointage du jour</h2>
                <Link to="/admin/rh/pointage" className="text-sm text-blue-700">Détail</Link>
              </div>
              <div className="mt-4 space-y-3">
                {([['Présents à l\'heure', d.today.present - d.today.late, 'bg-emerald-500'], ['En retard', d.today.late, 'bg-orange-500'], ['En congé', d.today.leave, 'bg-violet-500'],
                  ['Absents', d.today.absent, 'bg-red-500'], ['Pas encore pointé', d.today.not_clocked, 'bg-gray-300']] as [string, number, string][]).map(([l, n, c]) => (
                  <div key={l}>
                    <div className="flex justify-between text-sm"><span className="text-gray-700">{l}</span><span className="font-semibold tabular-nums">{n}</span></div>
                    <div className="mt-1 h-2 rounded-full bg-gray-100"><div className={`h-2 rounded-full ${c}`} style={{ width: `${d.today.total ? (n / d.today.total) * 100 : 0}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-gray-900">Contrats qui se terminent</h2>
                <span className="text-xs text-gray-500">45 prochains jours</span>
              </div>
              <div className="mt-3 divide-y">
                {d.expiring.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucun contrat n'arrive à échéance.</p>}
                {d.expiring.map((c) => (
                  <Link key={c.id} to={`/admin/rh/employes/${c.employee_id}`} className="flex items-center justify-between gap-2 py-2.5 no-underline">
                    <div>
                      <p className="font-medium text-gray-900">{c.first_name} {c.last_name}</p>
                      <p className="text-xs text-gray-500">{c.contract_type} · fin le {dateFr(c.end_date)}</p>
                    </div>
                    <span className={`text-sm font-semibold ${c.days_left <= 15 ? 'text-red-600' : 'text-orange-600'}`}>{c.days_left < 0 ? 'échu' : `J-${c.days_left}`}</span>
                  </Link>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-gray-900">Dernières paies</h2>
                <Link to="/admin/rh/paie" className="text-sm text-blue-700">Paie</Link>
              </div>
              <div className="mt-3 divide-y">
                {d.payroll.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucune paie pour le moment.</p>}
                {d.payroll.map((p) => (
                  <Link key={`${p.company}-${p.period}`} to={`/admin/rh/paie?mois=${p.period}&societe=${p.company}`} className="flex items-center justify-between gap-2 py-2.5 no-underline">
                    <div>
                      <p className="font-medium first-letter:uppercase text-gray-900">{monthLabel(p.period)}</p>
                      <p className="flex items-center gap-1.5 text-xs text-gray-500"><CompanyTag company={p.company} /> {p.totals?.employees ?? '—'} bulletin(s)</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold tabular-nums">{fcfa(p.totals?.net)}</p>
                      <StatusPill map={RUN_STATUS} value={p.status} />
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {d.pending.total > 0 && (
            <Link to="/admin/rh/validations" className="mt-6 flex items-center justify-between rounded-xl border border-orange-200 bg-orange-50 p-4 no-underline">
              <span className="flex items-center gap-2 text-sm font-medium text-orange-800"><Users className="h-5 w-5" />{d.pending.total} demande(s) attendent votre décision</span>
              <Button size="sm">Traiter</Button>
            </Link>
          )}
        </>
      )}
    </div>
  );
}
