import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Box, CheckCircle2, ChevronRight, Hourglass, Loader2, LogIn, LogOut, Palmtree, Truck, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import { pSend } from '@/lib/portail';
import { getHome, type EquipeHome } from '@/lib/equipe';
import { ECard, PLUS_ACTIONS, soon, useEquipe } from './EquipeLayout';

const nowDakar = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' });
const hm = (t: string | null) => (t ? String(t).slice(0, 5) : '');

// ─── E3 · Accueil ───────────────────────────────────────────────────────────
export default function EquipeAccueil() {
  const { me, reload } = useEquipe();
  const [home, setHome] = useState<EquipeHome | null>(null);
  const [clock, setClock] = useState(nowDakar());
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { getHome().then(setHome).catch((e) => toast.error(errMsg(e))); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(() => setClock(nowDakar()), 10000); return () => clearInterval(t); }, []);

  const t = me.today;
  const state = t.on_leave ? 'leave' : !t.workday && !t.clock_in ? 'off' : !t.clock_in ? 'in' : !t.clock_out ? 'out' : 'done';
  const punch = async () => {
    setBusy(true);
    try {
      await pSend('POST', state === 'in' ? '/clock-in' : '/clock-out');
      toast.success(state === 'in' ? 'Arrivée enregistrée' : 'Départ enregistré · bonne soirée');
      reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const pill = state === 'in' ? ['Non pointé', 'bg-[#F2F4F7] text-[#344054]']
    : state === 'out' ? [t.late_minutes ? `Arrivé ${hm(t.clock_in)} · retard ${t.late_minutes} min` : `Arrivé ${hm(t.clock_in)}`, t.late_minutes ? 'bg-[#FEF0C7] text-[#B54708]' : 'bg-[#DCFCE7] text-[#15803D]']
      : state === 'done' ? ['Journée terminée', 'bg-[#DCFCE7] text-[#15803D]']
        : state === 'leave' ? ['En congé', 'bg-[#EDE9FE] text-[#6D28D9]'] : ['Jour non travaillé', 'bg-[#F2F4F7] text-[#344054]'];

  const todo: { icon: ComponentType<{ className?: string }>; tone: string; title: string; sub: string; n: number; nTone: string; to?: string }[] = [];
  if (home?.can_work) {
    const d = home.to_deliver!; const c = home.to_collect!; const s = home.low_stock!;
    if (d.count) todo.push({ icon: Truck, tone: 'bg-[#EAF1FE] text-[#0B57D0]', title: 'Commandes à livrer', sub: `${d.names.join(', ')}${d.count > d.names.length ? `, +${d.count - d.names.length}` : ''}`, n: d.count, nTone: 'text-[#0B57D0]', to: '/equipe/ventes?tab=deliver' });
    if (c.count) todo.push({ icon: Wallet, tone: 'bg-[#FEF0C7] text-[#B54708]', title: 'Ventes à encaisser', sub: `Reste dû : ${fcfa(c.due)}`, n: c.count, nTone: 'text-[#B54708]', to: '/equipe/ventes?tab=collect' });
    if (s.count) todo.push({ icon: Box, tone: 'bg-[#FEE4E2] text-[#B42318]', title: 'Produits sous le seuil', sub: s.out ? `Dont ${s.out} en rupture` : 'Pensez à prévenir le patron', n: s.count, nTone: 'text-[#B42318]', to: '/equipe/stock?vue=bas' });
  }
  if (home?.pending.count) todo.push({ icon: Hourglass, tone: 'bg-[#F2F4F7] text-[#344054]', title: 'Mes demandes en attente', sub: home.pending.first || '', n: home.pending.count, nTone: 'text-[#344054]', to: '/equipe/moi/demandes' });

  return (
    <div className="flex flex-col gap-4">
      <ECard className="gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="m-0 text-sm text-[#5B6472] first-letter:uppercase">{dateFr(t.day, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <p className="m-0 text-[40px] font-bold leading-tight tabular-nums">{clock}</p>
          </div>
          <span className={cn('mt-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', pill[1])}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" />{pill[0]}
          </span>
        </div>
        {state === 'in' || state === 'out' ? (
          <button onClick={punch} disabled={busy}
            className={cn('flex h-14 items-center justify-center gap-2 rounded-xl text-lg font-semibold text-white disabled:opacity-60', state === 'in' ? 'bg-[#0B57D0]' : 'bg-[#C2410C]')}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : state === 'in' ? <LogIn className="h-5 w-5" /> : <LogOut className="h-5 w-5" />}
            {state === 'in' ? 'Pointer mon arrivée' : 'Pointer mon départ'}
          </button>
        ) : (
          <div className="flex h-14 items-center justify-center gap-2 rounded-xl bg-[#F8FAFC] font-semibold text-[#5B6472]">
            {state === 'done' ? <><CheckCircle2 className="h-5 w-5 text-[#15803D]" />Arrivée {hm(t.clock_in)} · départ {hm(t.clock_out)}</>
              : state === 'leave' ? <><Palmtree className="h-5 w-5 text-[#6D28D9]" />Bon congé !</> : 'Pas de pointage aujourd\'hui'}
          </div>
        )}
        <p className="m-0 text-sm text-[#5B6472]">
          {state === 'in' ? `Début de journée à ${me.hours.start}` : state === 'out' ? `Fin de journée à ${me.hours.end}` : `Horaires : ${me.hours.start} → ${me.hours.end}`}
        </p>
      </ECard>

      {!home ? (
        <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
      ) : todo.length > 0 ? (
        <ECard className="gap-0 p-0">
          <div className="flex items-center justify-between px-4 pb-1 pt-4">
            <h2 className="m-0 text-[17px] font-semibold">À faire aujourd'hui</h2>
            <span className="rounded-full bg-[#FEE4E2] px-2 py-0.5 text-xs font-bold text-[#B42318]">{todo.reduce((n, x) => n + x.n, 0)}</span>
          </div>
          {todo.map((x, i) => {
            const inner = (
              <>
                <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', x.tone)}><x.icon className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1"><p className="m-0 font-semibold">{x.title}</p><p className="m-0 truncate text-sm text-[#5B6472]">{x.sub}</p></div>
                <span className={cn('text-lg font-bold', x.nTone)}>{x.n}</span>
                <ChevronRight className="h-4 w-4 text-[#98A2B3]" />
              </>
            );
            const cls = cn('mx-4 flex items-center gap-3 py-3.5 text-left text-[#101828] no-underline', i > 0 && 'border-t border-[#F2F4F7]');
            return x.to ? <Link key={x.title} to={x.to} className={cls}>{inner}</Link>
              : <button key={x.title} onClick={soon} className={cls}>{inner}</button>;
          })}
        </ECard>
      ) : (
        <ECard className="flex-row items-center gap-3"><CheckCircle2 className="h-6 w-6 text-[#15803D]" /><span className="font-semibold">Rien en attente pour l'instant.</span></ECard>
      )}

      {home?.can_work && (
        <>
          <h2 className="m-0 mt-1 text-[17px] font-semibold">Raccourcis</h2>
          <div className="grid grid-cols-2 gap-3">
            {[PLUS_ACTIONS[0], PLUS_ACTIONS[1], PLUS_ACTIONS[2], PLUS_ACTIONS[4]].map((a) => (
              <Shortcut key={a.label} label={a.label === 'Nouvelle dépense' ? 'Dépense' : a.label} icon={a.icon} tone={a.tone} to={a.to} />
            ))}
          </div>
          <ECard>
            <h2 className="m-0 text-[17px] font-semibold">Mon activité du jour</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#EAF1FE] p-3"><p className="m-0 text-2xl font-bold text-[#0B57D0]">{home.today!.sales}</p><p className="m-0 text-sm text-[#0B57D0]">vente{home.today!.sales > 1 ? 's' : ''} · {fcfa(home.today!.sold)}</p></div>
              <div className="rounded-xl bg-[#DCFCE7] p-3"><p className="m-0 text-2xl font-bold text-[#15803D]">{fcfa(home.today!.collected)}</p><p className="m-0 text-sm text-[#15803D]">encaissé par moi</p></div>
            </div>
          </ECard>
        </>
      )}
    </div>
  );
}

const SHORTCUT_BG: Record<string, string> = { 'text-[#0B57D0]': 'bg-[#EAF1FE]', 'text-[#15803D]': 'bg-[#DCFCE7]', 'text-[#6D28D9]': 'bg-[#EDE9FE]', 'text-[#C2410C]': 'bg-[#FFEDD5]' };
function Shortcut({ label, icon: Icon, tone, to }: { label: string; icon: ComponentType<{ className?: string }>; tone: string; to: string | null }) {
  const nav = useNavigate();
  return (
    <button onClick={() => (to ? nav(to) : soon())}
      className="flex h-[108px] flex-col items-start justify-between rounded-2xl border border-[#E4E7EC] bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(16,24,40,0.05)] active:bg-[#F8FAFC]">
      <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', SHORTCUT_BG[tone], tone)}><Icon className="h-5 w-5" /></span>
      <span className="text-[17px] font-semibold">{label}</span>
    </button>
  );
}
