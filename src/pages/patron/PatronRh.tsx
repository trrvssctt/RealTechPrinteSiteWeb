import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronRight, Clock, Coins, Loader2, Search, Users, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dateFr, errMsg } from '@/lib/immo';
import { hhmm, rhGet, type Employee, type TodayStatus } from '@/lib/rh';
import { Card, Muted, PageTitle } from './PatronLayout';

export const STATUS_STYLE: Record<TodayStatus, [string, string]> = {
  PRESENT: ['Présent', 'bg-[#DCFCE7] text-[#15803D]'],
  RETARD: ['En retard', 'bg-[#FFEDD5] text-[#C2410C]'],
  ABSENT: ['Absent', 'bg-[#FEE4E2] text-[#B42318]'],
  NON_POINTE: ['Non pointé', 'bg-[#F2F4F7] text-[#344054]'],
  CONGE: ['En congé', 'bg-[#EDE9FE] text-[#6D28D9]'],
  SORTI: ['Sorti', 'bg-[#F2F4F7] text-[#344054]'],
};
export const ini = (e: { first_name: string; last_name: string }) => `${e.first_name[0] || ''}${e.last_name[0] || ''}`.toUpperCase();

export function StatusChip({ s }: { s: TodayStatus }) {
  const [l, c] = STATUS_STYLE[s];
  return <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold', c)}>{l}</span>;
}

export default function PatronRh() {
  const [list, setList] = useState<Employee[] | null>(null);
  const [filter, setFilter] = useState<'' | TodayStatus>('');
  const [q, setQ] = useState('');

  const load = useCallback(() => {
    rhGet<Employee[]>('/employees').then(setList).catch((e) => toast.error(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  const count = (s: TodayStatus) => (list || []).filter((e) => e.today_status === s).length;
  const present = count('PRESENT') + count('RETARD');
  const s = q.trim().toLowerCase();
  const shown = (list || []).filter((e) => (!filter || e.today_status === filter || (filter === 'PRESENT' && e.today_status === 'RETARD'))
    && (!s || `${e.first_name} ${e.last_name} ${e.position || ''}`.toLowerCase().includes(s)));

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title="Employés" subtitle={list ? `${list.length} employé(s) · deux sociétés` : undefined} />

      <Link to="/patron/equipe" className="flex items-center gap-3 rounded-xl bg-[#0B57D0] px-4 py-3.5 text-white no-underline">
        <Users className="h-5 w-5 shrink-0" />
        <span className="flex-1"><span className="block font-semibold">Mon équipe aujourd'hui</span><span className="text-xs opacity-90">Ventes, encaissements, dépenses, caisse, journal</span></span>
        <ChevronRight className="h-4 w-4" />
      </Link>

      <Link to="/patron/rh/pointage" className="no-underline">
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Pointage du jour</span>
            <ChevronRight className="h-4 w-4 text-[#5B6472]" />
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            <div><p className="m-0 text-xl font-bold text-[#15803D]">{present}</p><Muted>Présents</Muted></div>
            <div><p className="m-0 text-xl font-bold text-[#C2410C]">{count('RETARD')}</p><Muted>Retards</Muted></div>
            <div><p className="m-0 text-xl font-bold text-[#B42318]">{count('NON_POINTE') + count('ABSENT')}</p><Muted>Non pointés</Muted></div>
            <div><p className="m-0 text-xl font-bold text-[#6D28D9]">{count('CONGE')}</p><Muted>Congé</Muted></div>
          </div>
        </Card>
      </Link>

      <div className="grid grid-cols-3 gap-2">
        {[['/patron/rh/paie', Wallet, 'Paie'], ['/patron/rh/avances', Coins, 'Avances'], ['/patron/rh/pointage', Clock, 'Pointage']].map(([to, I, l]) => {
          const Icon = I as typeof Wallet;
          return (
            <Link key={to as string} to={to as string} className="flex flex-col items-center gap-1 rounded-xl border border-[#E4E7EC] bg-white py-3 text-xs font-semibold text-[#101828] no-underline">
              <Icon className="h-5 w-5 text-[#0B57D0]" />{l as string}
            </Link>
          );
        })}
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3">
        <Search className="h-4 w-4 text-[#5B6472]" />
        <input className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none" placeholder="Rechercher un employé" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
        {([['', `Tous · ${list?.length || 0}`], ['PRESENT', `Présents · ${present}`], ['RETARD', `En retard · ${count('RETARD')}`], ['NON_POINTE', `Non pointés · ${count('NON_POINTE')}`], ['CONGE', `Congé · ${count('CONGE')}`]] as [string, string][]).map(([k, l]) => (
          <button key={k || 'all'} onClick={() => setFilter(k as TodayStatus | '')}
            className={cn('shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold', filter === k ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#E4E7EC] bg-white text-[#344054]')}>{l}</button>
        ))}
      </div>

      {!list ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div> : (
        <Card className="gap-0 p-0">
          {shown.map((e) => (
            <Link key={e.id} to={`/patron/rh/employe/${e.id}`} className="flex items-center gap-3 border-b border-[#F2F4F7] px-4 py-3 text-[#101828] no-underline last:border-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EAF1FE] text-sm font-bold text-[#0B57D0]">{ini(e)}</div>
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-sm font-semibold">{e.first_name} {e.last_name}</p>
                <p className="m-0 truncate text-xs text-[#5B6472]">{[e.position, e.company === 'albouraq' ? 'Al Bouraq' : e.department].filter(Boolean).join(' · ')}</p>
                <p className="m-0 text-xs text-[#5B6472]">
                  {e.today_status === 'CONGE' ? `Retour après le ${dateFr(e.leave_until, { day: 'numeric', month: 'short' })}` : e.clock_in ? `Arrivé(e) à ${hhmm(e.clock_in)}` : 'Aucun pointage'}
                </p>
              </div>
              {e.today_status && <StatusChip s={e.today_status} />}
            </Link>
          ))}
          {shown.length === 0 && <p className="p-4 text-sm text-[#5B6472]">Aucun employé.</p>}
        </Card>
      )}
    </div>
  );
}
