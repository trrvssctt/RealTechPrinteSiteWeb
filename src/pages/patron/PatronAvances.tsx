import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Coins, Gift, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errMsg, fcfa, num } from '@/lib/immo';
import { monthLabel, rhGet, type Advance, type Bonus, type Employee } from '@/lib/rh';
import EntryDialog from '@/components/rh/EntryDialogs';
import { Card, Muted, PageTitle } from './PatronLayout';

export default function PatronAvances() {
  const [data, setData] = useState<{ period: string; advances: Advance[]; bonuses: Bonus[] } | null>(null);
  const [tab, setTab] = useState<'avances' | 'primes' | 'historique'>('avances');
  const [emps, setEmps] = useState<Employee[]>([]);
  const [pick, setPick] = useState<'advance' | 'bonus' | null>(null);
  const [emp, setEmp] = useState<Employee | null>(null);
  const [empId, setEmpId] = useState('');

  const load = useCallback(() => {
    rhGet<typeof data>('/advances-bonuses').then(setData).catch((e) => toast.error(errMsg(e)));
  }, []);
  useEffect(load, [load]);
  useEffect(() => { if (pick && !emps.length) rhGet<Employee[]>('/employees').then((l) => { setEmps(l); setEmpId(l[0]?.id || ''); }).catch(() => {}); }, [pick, emps.length]);

  if (!data) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
  const open = data.advances.filter((a) => a.status === 'EN_COURS');
  const owed = open.reduce((t, a) => t + Number(a.amount) - Number(a.repaid), 0);
  const monthBonuses = data.bonuses.filter((b) => b.period === data.period);

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title="Avances et primes" />
      <div className="grid grid-cols-2 gap-2">
        <Card className="gap-0.5 p-3"><Muted>Avances en cours</Muted><b className="text-lg">{num(owed)}</b><Muted>FCFA · {open.length} employé(s)</Muted></Card>
        <Card className="gap-0.5 p-3"><Muted>Primes de {monthLabel(data.period).split(' ')[0]}</Muted><b className="text-lg">{num(monthBonuses.reduce((t, b) => t + Number(b.amount), 0))}</b><Muted>FCFA · {monthBonuses.length} prime(s)</Muted></Card>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setPick('bonus')} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border bg-white text-sm font-semibold"><Gift className="h-4 w-4" />Nouvelle prime</button>
        <button onClick={() => setPick('advance')} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#0B57D0] text-sm font-semibold text-white"><Coins className="h-4 w-4" />Nouvelle avance</button>
      </div>
      <div className="flex rounded-xl border bg-white p-1">
        {([['avances', `Avances · ${open.length}`], ['primes', `Primes · ${data.bonuses.length}`], ['historique', 'Historique']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cn('flex-1 rounded-lg py-2 text-xs font-semibold', tab === k ? 'bg-[#EAF1FE] text-[#0B57D0]' : 'text-[#5B6472]')}>{l}</button>
        ))}
      </div>
      <Card className="gap-0 p-0">
        {tab !== 'primes' && (tab === 'avances' ? open : data.advances.filter((a) => a.status !== 'EN_COURS')).map((a) => {
          const paidMonths = Math.round(Number(a.repaid) / Math.max(1, Number(a.monthly)));
          return (
            <div key={a.id} className="border-b border-[#F2F4F7] px-4 py-3 last:border-0">
              <div className="flex items-center justify-between"><b className="text-sm">{a.first_name} {a.last_name}</b><b className="text-sm">{num(a.amount)}</b></div>
              <Muted>{a.kind === 'PRET' ? 'Prêt' : 'Avance'} · {num(a.monthly)} / mois · {a.status === 'EN_COURS' ? `${paidMonths} mois remboursé(s) sur ${a.months}` : a.status.toLowerCase().replace('_', ' ')}</Muted>
              {a.status === 'EN_COURS' && <div className="mt-1.5 h-1.5 rounded-full bg-[#F2F4F7]"><div className="h-1.5 rounded-full bg-[#15803D]" style={{ width: `${Math.min(100, (Number(a.repaid) / Number(a.amount)) * 100)}%` }} /></div>}
            </div>
          );
        })}
        {tab === 'primes' && data.bonuses.map((b) => (
          <div key={b.id} className="flex items-center justify-between border-b border-[#F2F4F7] px-4 py-3 last:border-0">
            <div><b className="text-sm">{b.first_name} {b.last_name}</b><br /><Muted>{b.label} · {monthLabel(b.period)}{b.payslip_id ? ' · versée' : ''}</Muted></div>
            <b className="text-sm">{fcfa(b.amount)}</b>
          </div>
        ))}
        {((tab === 'avances' && !open.length) || (tab === 'primes' && !data.bonuses.length)) && <p className="p-4 text-sm text-[#5B6472]">Rien pour le moment.</p>}
      </Card>

      {pick && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4" onClick={() => setPick(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <p className="m-0 mb-3 font-semibold">{pick === 'advance' ? 'Nouvelle avance pour…' : 'Nouvelle prime pour…'}</p>
            <select value={empId} onChange={(e) => setEmpId(e.target.value)} className="h-11 w-full rounded-xl border bg-white px-3">
              {emps.map((e) => <option key={e.id} value={e.id}>{e.first_name} {e.last_name}</option>)}
            </select>
            <button disabled={!empId} onClick={() => { setEmp(emps.find((e) => e.id === empId) || null); }} className="mt-3 h-11 w-full rounded-xl bg-[#0B57D0] font-semibold text-white">Continuer</button>
          </div>
        </div>
      )}
      {pick && emp && (
        <EntryDialog kind={pick} open onOpenChange={(o) => { if (!o) { setEmp(null); setPick(null); } }} employeeId={emp.id} employeeName={`${emp.first_name} ${emp.last_name}`}
          baseSalary={emp.base_salary ? Number(emp.base_salary) : undefined} onSaved={load} />
      )}
    </div>
  );
}
