import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dateFr, errMsg } from '@/lib/immo';
import { hhmm, rhGet, rhSend, todayDakar, type TodayStatus } from '@/lib/rh';
import { Card, Muted, PageTitle } from './PatronLayout';
import { StatusChip, ini } from './PatronRh';

interface Board {
  day: string; hours: string; tolerance: number;
  counts: { total: number; present: number; late: number; absent: number; not_clocked: number; leave: number };
  employees: { id: string; first_name: string; last_name: string; position: string | null; clock_in: string | null; clock_out: string | null; late_minutes: number | null; leave_until: string | null; status: TodayStatus }[];
}

export default function PatronPointage() {
  const [b, setB] = useState<Board | null>(null);
  const [filter, setFilter] = useState<'' | TodayStatus>('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => { rhGet<Board>('/attendance').then(setB).catch((e) => toast.error(errMsg(e))); }, []);
  useEffect(load, [load]);

  // Pointer à la place d'un employé (oubli, téléphone en panne) : heure actuelle
  const punch = async (id: string) => {
    setBusy(id);
    const now = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' });
    try {
      await rhSend('PUT', `/employees/${id}/attendance`, { day: todayDakar(), clock_in: now, note: 'Pointé par la direction' });
      toast.success(`Arrivée enregistrée à ${now}`);
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  if (!b) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
  const shown = b.employees.filter((e) => !filter || e.status === filter || (filter === 'NON_POINTE' && e.status === 'ABSENT'));

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title="Pointage du jour" subtitle={`Horaires : ${b.hours} · tolérance ${b.tolerance} min`} />
      <Card>
        <p className="m-0 text-sm font-semibold first-letter:uppercase">{dateFr(b.day, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#DCFCE7] p-2"><p className="m-0 text-xl font-bold text-[#15803D]">{b.counts.present}</p><Muted>Présents</Muted></div>
          <div className="rounded-xl bg-[#FFEDD5] p-2"><p className="m-0 text-xl font-bold text-[#C2410C]">{b.counts.late}</p><Muted>Retards</Muted></div>
          <div className="rounded-xl bg-[#FEE4E2] p-2"><p className="m-0 text-xl font-bold text-[#B42318]">{b.counts.absent + b.counts.not_clocked}</p><Muted>Non pointés</Muted></div>
        </div>
      </Card>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {([['', `Tous · ${b.counts.total}`], ['RETARD', `Retards · ${b.counts.late}`], ['NON_POINTE', `Non pointés · ${b.counts.absent + b.counts.not_clocked}`], ['CONGE', `Congé · ${b.counts.leave}`]] as [string, string][]).map(([k, l]) => (
          <button key={k || 'all'} onClick={() => setFilter(k as TodayStatus | '')}
            className={cn('shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold', filter === k ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#E4E7EC] bg-white text-[#344054]')}>{l}</button>
        ))}
      </div>
      <Card className="gap-0 p-0">
        {shown.map((e) => (
          <div key={e.id} className="flex items-center gap-3 border-b border-[#F2F4F7] px-4 py-3 last:border-0">
            <Link to={`/patron/rh/employe/${e.id}`} className="flex min-w-0 flex-1 items-center gap-3 text-[#101828] no-underline">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EAF1FE] text-sm font-bold text-[#0B57D0]">{ini(e)}</div>
              <div className="min-w-0">
                <p className="m-0 truncate text-sm font-semibold">{e.first_name} {e.last_name}</p>
                <p className="m-0 text-xs text-[#5B6472]">
                  {e.status === 'CONGE' ? `En congé jusqu'au ${dateFr(e.leave_until, { day: 'numeric', month: 'short' })}` : e.clock_in ? `Arrivée ${hhmm(e.clock_in)} · Départ ${hhmm(e.clock_out)}${e.late_minutes ? ` · +${e.late_minutes} min` : ''}` : 'Aucun pointage'}
                </p>
              </div>
            </Link>
            {(e.status === 'NON_POINTE' || e.status === 'ABSENT') ? (
              <button onClick={() => punch(e.id)} disabled={busy === e.id} className="shrink-0 rounded-lg border border-[#0B57D0] px-3 py-1.5 text-xs font-semibold text-[#0B57D0]">
                {busy === e.id ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Pointer'}
              </button>
            ) : <StatusChip s={e.status} />}
          </div>
        ))}
        {shown.length === 0 && <p className="p-4 text-sm text-[#5B6472]">Personne dans cette catégorie.</p>}
      </Card>
    </div>
  );
}
