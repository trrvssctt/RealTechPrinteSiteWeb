import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { CalendarDays, CheckCircle2, Clock, FileText, Loader2, LogIn, LogOut, Timer, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dateFr, errMsg } from '@/lib/immo';
import { LEAVE_KINDS, REQ_STATUS, hhmm, hours, monthLabel, shiftPeriod } from '@/lib/rh';
import { pGet, pSend, type PortalRequests } from '@/lib/portail';
import { StatusPill } from '@/components/immo/ImmoUi';
import { PCard, usePortal } from './PortailLayout';

const nowDakar = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Africa/Dakar' });

export default function PortailAccueil() {
  const { me, reload } = usePortal();
  const [clock, setClock] = useState(nowDakar());
  const [busy, setBusy] = useState(false);
  const [req, setReq] = useState<PortalRequests | null>(null);

  useEffect(() => {
    const t = setInterval(() => setClock(nowDakar()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { pGet<PortalRequests>('/requests').then(setReq).catch(() => {}); }, []);

  const t = me.today;
  const state = t.on_leave ? 'leave' : !t.clock_in ? 'in' : !t.clock_out ? 'out' : 'done';
  const punch = async () => {
    setBusy(true);
    try {
      await pSend('POST', state === 'in' ? '/clock-in' : '/clock-out');
      toast.success(state === 'in' ? 'Arrivée enregistrée' : 'Départ enregistré · bonne soirée');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const m = me.month;
  const bal = m.balance_minutes;
  const tone = bal >= 0 && m.absences === 0 ? 'ok' : bal > -60 && m.absences === 0 ? 'warn' : 'bad';
  const period = t.day.slice(0, 7);
  const payDay = `${period}-${String(me.pay_day).padStart(2, '0')}`;
  const nextPay = t.day <= payDay ? payDay : `${shiftPeriod(period, 1)}-${String(me.pay_day).padStart(2, '0')}`;

  const recent = req ? [
    ...req.leaves.map((l) => ({ id: l.id, at: l.created_at, icon: CalendarDays, title: l.kind === 'JUSTIFICATION' ? `Justification ${l.justify_type === 'RETARD' ? 'de retard' : "d'absence"}` : `${LEAVE_KINDS[l.kind]}${Number(l.days) ? ` · ${Number(l.days)} j` : ''}`, sub: l.start_date === l.end_date ? dateFr(l.start_date) : `${dateFr(l.start_date, { day: 'numeric', month: 'short' })} → ${dateFr(l.end_date, { day: 'numeric', month: 'short' })}`, status: l.status })),
    ...req.overtime.map((o) => ({ id: o.id, at: o.created_at, icon: Timer, title: `Heures sup · ${hours(o.approved_minutes ?? o.minutes)}`, sub: `${dateFr(o.day, { weekday: 'short', day: 'numeric', month: 'short' })} · ${o.start_time.slice(0, 5)} → ${o.end_time.slice(0, 5)}`, status: o.status })),
    ...req.advances.map((a) => ({ id: a.id, at: a.created_at, icon: Wallet, title: `${a.kind === 'PRET' ? 'Prêt' : 'Avance'} · ${Number(a.amount).toLocaleString('fr-FR')} FCFA`, sub: `${a.months} mois`, status: a.status })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4) : [];

  return (
    <div>
      <p className="text-sm first-letter:uppercase text-gray-500">{dateFr(t.day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <h1 className="mb-5 text-2xl font-bold">Bonjour {me.first_name}</h1>

      <div className="grid gap-5 lg:grid-cols-2">
        <PCard className="flex flex-col items-center text-center">
          <div className="flex w-full items-center justify-between text-sm">
            <span className="font-semibold">Pointage</span>
            <span className="text-gray-500">Horaires : {me.hours.start} → {me.hours.end}</span>
          </div>
          <p className="mt-4 font-mono text-5xl font-bold tabular-nums">{clock}</p>
          <span className={cn('mt-3 rounded-full px-3 py-1 text-xs font-semibold',
            state === 'in' ? 'bg-gray-100 text-gray-700' : state === 'out' ? (t.late_minutes ? 'bg-orange-50 text-orange-800' : 'bg-emerald-50 text-emerald-700') : state === 'leave' ? 'bg-violet-50 text-violet-700' : 'bg-blue-50 text-blue-700')}>
            {state === 'in' ? (t.workday ? 'Pas encore pointé' : 'Jour non travaillé') : state === 'out' ? (t.late_minutes ? `En cours de journée · retard de ${t.late_minutes} min` : 'En cours de journée') : state === 'leave' ? `En congé (${LEAVE_KINDS[t.on_leave as keyof typeof LEAVE_KINDS] || t.on_leave})` : 'Journée terminée'}
          </span>

          {state === 'in' || state === 'out' ? (
            <button onClick={punch} disabled={busy}
              className={cn('mt-6 flex h-44 w-44 flex-col items-center justify-center gap-2 rounded-full text-lg font-bold text-white shadow-xl ring-[14px] transition-transform active:scale-95 disabled:opacity-70',
                state === 'in' ? 'bg-[#0B57D0] ring-blue-100' : 'bg-[#C2410C] ring-orange-100')}>
              {busy ? <Loader2 className="h-7 w-7 animate-spin" /> : state === 'in' ? <LogIn className="h-7 w-7" /> : <LogOut className="h-7 w-7" />}
              {state === 'in' ? 'Pointer mon arrivée' : 'Pointer mon départ'}
            </button>
          ) : (
            <div className="mt-6 flex h-44 w-44 flex-col items-center justify-center gap-2 rounded-full bg-gray-50 text-gray-500 ring-[14px] ring-gray-100">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              <span className="text-sm font-semibold">{state === 'leave' ? 'Bon congé' : 'À demain'}</span>
            </div>
          )}
          <p className="mt-5 text-sm text-gray-500">
            {t.clock_in ? `Arrivée à ${hhmm(t.clock_in)}` : 'Pointez dès votre arrivée'}
            {t.clock_out ? ` · départ à ${hhmm(t.clock_out)}` : t.clock_in ? ` · départ prévu ${me.hours.end}` : ''}
          </p>
        </PCard>

        <div className="space-y-5">
          <PCard>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold first-letter:uppercase">Bilan de {monthLabel(period).split(' ')[0]}</h2>
              <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', tone === 'ok' ? 'bg-emerald-50 text-emerald-700' : tone === 'warn' ? 'bg-amber-50 text-amber-800' : 'bg-red-50 text-red-700')}>
                ● {tone === 'ok' ? 'Équilibré' : tone === 'warn' ? 'À surveiller' : 'Retenue possible'}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-blue-50 p-3"><p className="text-xl font-bold text-blue-800">+{hours(m.overtime_minutes)}</p><p className="text-xs font-semibold text-blue-800">Heures sup</p></div>
              <div className="rounded-xl bg-orange-50 p-3"><p className="text-xl font-bold text-orange-800">{m.late_minutes ? `−${hours(m.late_minutes)}` : '0'}</p><p className="text-xs font-semibold text-orange-800">Retards</p></div>
              <div className="rounded-xl bg-red-50 p-3"><p className="text-xl font-bold text-red-800">{m.absences}</p><p className="text-xs font-semibold text-red-800">Absence{m.absences > 1 ? 's' : ''}</p></div>
            </div>
            <p className="mt-3 text-sm text-gray-600">
              {m.absences > 0
                ? <>Vous avez {m.absences} absence(s) sans justificatif. <Link to="/portail/justifier" className="font-semibold text-blue-700">Justifier</Link></>
                : tone === 'ok' ? 'Aucune retenue prévue ce mois-ci.' : 'Vos retards dépassent vos heures sup ce mois-ci.'}
            </p>
          </PCard>

          <div className="grid grid-cols-2 gap-5">
            <PCard>
              <div className="flex items-start justify-between"><p className="text-sm text-gray-500">Congés restants</p><CalendarDays className="h-5 w-5 text-emerald-600" /></div>
              <p className="mt-1 text-2xl font-bold text-emerald-700">{me.balance.remaining} j</p>
              <p className="text-xs text-gray-500">Acquis {me.balance.acquired} · Pris {me.balance.taken}</p>
            </PCard>
            <Link to="/portail/bulletins" className="no-underline">
              <PCard>
                <div className="flex items-start justify-between"><p className="text-sm text-gray-500">Prochaine paie</p><FileText className="h-5 w-5 text-blue-600" /></div>
                <p className="mt-1 text-2xl font-bold text-blue-700">{dateFr(nextPay, { day: 'numeric', month: 'short' })}</p>
                <p className="text-xs first-letter:uppercase text-gray-500">{me.last_payslip ? `Dernier : ${monthLabel(me.last_payslip.period)}` : 'Aucun bulletin encore'}</p>
              </PCard>
            </Link>
          </div>

          <PCard>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Mes demandes récentes</h2>
              <Link to="/portail/demandes" className="text-sm font-semibold text-blue-700">Tout voir</Link>
            </div>
            <div className="mt-2 divide-y">
              {recent.map((r) => (
                <div key={r.id} className="flex items-center gap-3 py-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><r.icon className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{r.title}</p><p className="truncate text-xs text-gray-500">{r.sub}</p></div>
                  <StatusPill map={REQ_STATUS} value={r.status} />
                </div>
              ))}
              {req && recent.length === 0 && <p className="py-4 text-center text-sm text-gray-500">Aucune demande pour le moment.</p>}
              {!req && <div className="flex justify-center py-4"><Clock className="h-5 w-5 animate-pulse text-gray-300" /></div>}
            </div>
          </PCard>
        </div>
      </div>
    </div>
  );
}
