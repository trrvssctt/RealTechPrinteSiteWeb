import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { dateFr, errMsg } from '@/lib/immo';
import { LEAVE_KINDS, TODAY_STATUS, hhmm, rhGet, todayDakar, type Company, type LeaveKind, type TodayStatus } from '@/lib/rh';
import { Avatar, CompanySwitch, CompanyTag, Kpi, RhHeader, StatusPill, useCompany } from '@/components/rh/RhUi';
import EntryDialog from '@/components/rh/EntryDialogs';

interface Board {
  day: string; workday: boolean; hours: string; tolerance: number;
  counts: { total: number; present: number; late: number; absent: number; not_clocked: number; leave: number };
  employees: {
    id: string; first_name: string; last_name: string; position: string | null; company: Company; department: string | null;
    clock_in: string | null; clock_out: string | null; late_minutes: number | null; source: string | null; note: string | null;
    leave_kind: LeaveKind | null; leave_until: string | null; status: TodayStatus;
  }[];
}

const shift = (d: string, n: number) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

export default function RhPointage() {
  const [company, setCompany] = useCompany();
  const [day, setDay] = useState(todayDakar());
  const [b, setB] = useState<Board | null>(null);
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const today = todayDakar();

  const load = useCallback(() => {
    rhGet<Board>(`/attendance?day=${day}${company ? `&company=${company}` : ''}`).then(setB).catch((e) => toast.error(errMsg(e)));
  }, [day, company]);
  useEffect(load, [load]);

  return (
    <div>
      <RhHeader
        title="Pointage"
        subtitle={b ? `Horaires ${b.hours} · tolérance ${b.tolerance} min` : undefined}
        actions={<CompanySwitch value={company} onChange={setCompany} />}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" onClick={() => setDay((d) => shift(d, -1))}><ChevronLeft className="h-4 w-4" /></Button>
        <Input type="date" className="w-44" max={today} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <Button variant="outline" size="icon" disabled={day >= today} onClick={() => setDay((d) => shift(d, 1))}><ChevronRight className="h-4 w-4" /></Button>
        {day !== today && <Button variant="ghost" onClick={() => setDay(today)}>Aujourd'hui</Button>}
        <span className="inline-block text-sm first-letter:uppercase text-gray-600">{dateFr(day, { weekday: 'long', day: 'numeric', month: 'long' })}{b && !b.workday ? ' · jour non travaillé' : ''}</span>
      </div>

      {!b ? <Skeleton className="h-64 rounded-xl" /> : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Kpi label="Présents" value={b.counts.present} tone="green" sub={`sur ${b.counts.total}`} />
            <Kpi label="En retard" value={b.counts.late} tone="orange" />
            <Kpi label="En congé" value={b.counts.leave} tone="violet" />
            <Kpi label="Absents" value={b.counts.absent} tone="red" />
            <Kpi label="Pas encore pointé" value={b.counts.not_clocked} />
          </div>
          <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead className="border-b bg-gray-50 text-left text-xs uppercase text-gray-500">
                <tr><th className="px-4 py-3">Employé</th><th className="px-4 py-3">Statut</th><th className="px-4 py-3">Arrivée</th><th className="px-4 py-3">Départ</th><th className="px-4 py-3">Note</th><th /></tr>
              </thead>
              <tbody className="divide-y">
                {b.employees.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={`${e.first_name} ${e.last_name}`} className="from-blue-500 to-indigo-600" />
                        <div>
                          <Link to={`/admin/rh/employes/${e.id}`} className="font-medium text-gray-900 hover:underline">{e.first_name} {e.last_name}</Link>
                          <p className="flex items-center gap-1.5 text-xs text-gray-500">{!company && <CompanyTag company={e.company} />}{e.position || ''}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill map={TODAY_STATUS} value={e.status} />
                      {e.leave_kind && <p className="mt-0.5 text-xs text-gray-500">{LEAVE_KINDS[e.leave_kind]} jusqu'au {dateFr(e.leave_until)}</p>}
                    </td>
                    <td className="px-4 py-3">{hhmm(e.clock_in)}{e.late_minutes ? <span className="ml-1 text-xs font-medium text-orange-700">+{e.late_minutes} min</span> : null}</td>
                    <td className="px-4 py-3">{hhmm(e.clock_out)}</td>
                    <td className="px-4 py-3 text-xs text-gray-500">{[e.source === 'admin' ? 'corrigé' : e.source, e.note].filter(Boolean).join(' · ')}</td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="ghost" onClick={() => setEdit({ id: e.id, name: `${e.first_name} ${e.last_name}` })}><Pencil className="h-4 w-4" /></Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {b.employees.length === 0 && <p className="py-8 text-center text-sm text-gray-500">Aucun employé actif.</p>}
          </div>
        </>
      )}

      {edit && <EntryDialog kind="attendance" open onOpenChange={(o) => !o && setEdit(null)} employeeId={edit.id} employeeName={edit.name} initialDay={day} onSaved={load} />}
    </div>
  );
}
