import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Coins, Gift } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { errMsg, fcfa } from '@/lib/immo';
import { REQ_STATUS, monthLabel, rhGet, rhSend, type Advance, type Bonus, type Employee } from '@/lib/rh';
import { CompanySwitch, CompanyTag, Field, Kpi, NativeSelect, RhHeader, StatusPill, useCompany } from '@/components/rh/RhUi';
import EntryDialog from '@/components/rh/EntryDialogs';

export default function RhAvances() {
  const [company, setCompany] = useCompany();
  const [data, setData] = useState<{ period: string; advances: Advance[]; bonuses: Bonus[] } | null>(null);
  const [pick, setPick] = useState<'advance' | 'bonus' | null>(null);
  const [emps, setEmps] = useState<Employee[]>([]);
  const [empId, setEmpId] = useState('');
  const [entry, setEntry] = useState<{ kind: 'advance' | 'bonus'; emp: Employee } | null>(null);

  const load = useCallback(() => {
    rhGet<typeof data>(`/advances-bonuses${company ? `?company=${company}` : ''}`).then(setData).catch((e) => toast.error(errMsg(e)));
  }, [company]);
  useEffect(load, [load]);
  useEffect(() => {
    if (pick) rhGet<Employee[]>(`/employees${company ? `?company=${company}` : ''}`).then((l) => { setEmps(l); setEmpId(l[0]?.id || ''); }).catch(() => {});
  }, [pick, company]);

  const open = (data?.advances || []).filter((a) => a.status === 'EN_COURS');
  const owed = open.reduce((t, a) => t + Number(a.amount) - Number(a.repaid), 0);
  const monthly = open.reduce((t, a) => t + Math.min(Number(a.monthly), Number(a.amount) - Number(a.repaid)), 0);
  const bonusMonth = (data?.bonuses || []).filter((b) => b.period === data?.period).reduce((t, b) => t + Number(b.amount), 0);

  return (
    <div>
      <RhHeader
        title="Avances et primes"
        actions={
          <>
            <CompanySwitch value={company} onChange={setCompany} />
            <Button variant="outline" onClick={() => setPick('advance')}><Coins className="mr-2 h-4 w-4" />Accorder une avance</Button>
            <Button onClick={() => setPick('bonus')}><Gift className="mr-2 h-4 w-4" />Ajouter une prime</Button>
          </>
        }
      />

      {!data ? <Skeleton className="h-64 rounded-xl" /> : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <Kpi label="Reste dû par les employés" value={fcfa(owed)} tone="orange" sub={`${open.length} avance(s) ou prêt(s) en cours`} />
            <Kpi label="Retenues prévues par mois" value={fcfa(monthly)} tone="violet" />
            <Kpi label={`Primes de ${monthLabel(data.period)}`} value={fcfa(bonusMonth)} tone="green" />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <h2 className="font-semibold">Avances et prêts</h2>
              <div className="mt-3 divide-y">
                {data.advances.map((a) => (
                  <div key={a.id} className="py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <Link to={`/admin/rh/employes/${a.employee_id}`} className="font-medium text-gray-900 hover:underline">{a.first_name} {a.last_name}</Link>
                      <StatusPill map={REQ_STATUS} value={a.status} />
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-gray-500">
                      {!company && a.company && <CompanyTag company={a.company} />}
                      {a.kind === 'PRET' ? 'Prêt' : 'Avance'} {fcfa(a.amount)} · {fcfa(a.monthly)} / mois · {a.reason}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${Math.min(100, (Number(a.repaid) / Number(a.amount)) * 100)}%` }} /></div>
                      <span className="text-xs tabular-nums text-gray-600">{fcfa(a.repaid)} / {fcfa(a.amount)}</span>
                    </div>
                  </div>
                ))}
                {data.advances.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucune avance.</p>}
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <h2 className="font-semibold">Primes des 6 derniers mois</h2>
              <div className="mt-3 divide-y">
                {data.bonuses.map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 py-3 text-sm">
                    <div>
                      <Link to={`/admin/rh/employes/${b.employee_id}`} className="font-medium text-gray-900 hover:underline">{b.first_name} {b.last_name}</Link>
                      <p className="text-xs text-gray-500">{b.label} · {monthLabel(b.period)}{b.payslip_id ? ' · versée' : ''}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums">{fcfa(b.amount)}</span>
                      {!b.payslip_id && (
                        <Button size="sm" variant="ghost" className="text-red-600" onClick={async () => {
                          try { await rhSend('DELETE', `/bonuses/${b.id}`); toast.success('Prime supprimée'); load(); } catch (e) { toast.error(errMsg(e)); }
                        }}>Supprimer</Button>
                      )}
                    </div>
                  </div>
                ))}
                {data.bonuses.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucune prime.</p>}
              </div>
            </div>
          </div>
        </>
      )}

      <Dialog open={!!pick} onOpenChange={(o) => !o && setPick(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{pick === 'advance' ? 'Avance pour…' : 'Prime pour…'}</DialogTitle></DialogHeader>
          <Field label="Employé">
            <NativeSelect value={empId} onChange={(e) => setEmpId(e.target.value)}>
              {emps.map((e) => <option key={e.id} value={e.id}>{e.first_name} {e.last_name}{e.position ? ` · ${e.position}` : ''}</option>)}
            </NativeSelect>
          </Field>
          <DialogFooter>
            <Button disabled={!empId} onClick={() => { const emp = emps.find((x) => x.id === empId); if (emp && pick) setEntry({ kind: pick, emp }); setPick(null); }}>Continuer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {entry && (
        <EntryDialog kind={entry.kind} open onOpenChange={(o) => !o && setEntry(null)} employeeId={entry.emp.id} employeeName={`${entry.emp.first_name} ${entry.emp.last_name}`}
          baseSalary={entry.emp.base_salary ? Number(entry.emp.base_salary) : undefined} onSaved={load} />
      )}
    </div>
  );
}
