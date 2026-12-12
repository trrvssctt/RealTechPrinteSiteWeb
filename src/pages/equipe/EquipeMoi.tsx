import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle, Banknote, BarChart3, Box, CalendarDays, CheckCircle2, ChevronRight, Clock, FileText, Loader2, LogOut, Receipt, Send, ShoppingCart, Truck, User, Wallet, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { dateFr, errMsg } from '@/lib/immo';
import { monthLabel } from '@/lib/rh';
import { pGet, pSend, type PortalRequests } from '@/lib/portail';
import { forgetDevice, getNotifications, isUnread, markNotifsSeen, type EquipeNotif } from '@/lib/equipe';
import { EmbeddedPortal } from '@/pages/portail/PortailLayout';
import { Avatar, ECard, ETopBar, useEquipe } from './EquipeLayout';

const hoursTxt = (min: number) => { const h = Math.floor(Math.abs(min) / 60); const m = Math.abs(min) % 60; return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`; };

// ─── E26 · Moi ──────────────────────────────────────────────────────────────
export default function EquipeMoi() {
  const { me } = useEquipe();
  const navigate = useNavigate();
  const [req, setReq] = useState<PortalRequests | null>(null);
  useEffect(() => { pGet<PortalRequests>('/requests').then(setReq).catch(() => {}); }, []);

  const m = me.month;
  const bal = m.balance_minutes;
  const ok = bal >= 0 && m.absences === 0;
  const verdict = ok ? (m.overtime_minutes > 0 && m.late_minutes > 0 ? 'Les heures sup couvrent le retard.' : 'Rien à rattraper ce mois-ci.')
    : m.absences ? `${m.absences} absence${m.absences > 1 ? 's' : ''} à justifier.` : `Il manque ${hoursTxt(bal)} sur le mois.`;
  const pending = req ? [...req.leaves, ...req.overtime, ...req.advances].filter((x) => x.status === 'EN_ATTENTE').length : me.pending;

  const contractTxt = me.contract
    ? `${me.contract.contract_type} · depuis ${dateFr(me.contract.start_date, { month: 'long', year: 'numeric' })}` : null;
  const items: { to: string; icon: ComponentType<{ className?: string }>; label: string; sub?: string | null }[] = [
    { to: 'conges', icon: CalendarDays, label: 'Mes congés', sub: `${me.balance.remaining} jour${Number(me.balance.remaining) > 1 ? 's' : ''} restant${Number(me.balance.remaining) > 1 ? 's' : ''}` },
    { to: 'demandes', icon: Send, label: 'Mes demandes', sub: pending ? `${pending} en attente` : null },
    { to: 'depenses', icon: Receipt, label: 'Mes dépenses' },
    // Rapports de l'activité (ventes, stock, dépenses), comme sur l'admin web
    ...(me.can_work ? [{ to: 'rapports', icon: BarChart3, label: 'Rapports', sub: 'Ventes, sorties de stock, dépenses' }] : []),
    { to: 'heures-sup', icon: Clock, label: 'Heures sup' },
    { to: 'avance', icon: Banknote, label: 'Avance sur salaire', sub: me.advance ? `En cours · ${Number(me.advance.monthly).toLocaleString('fr-FR')} F par mois` : null },
    { to: 'justifier', icon: AlertTriangle, label: 'Justifier une absence' },
    { to: 'bulletins', icon: Wallet, label: 'Mes bulletins', sub: me.last_payslip ? `${monthLabel(me.last_payslip.period)} disponible` : null },
    { to: 'documents', icon: FileText, label: 'Documents et contrat', sub: contractTxt },
    { to: 'profil', icon: User, label: 'Mon profil', sub: 'Adresse, e-mail, contact d\'urgence' },
  ];

  const logout = async () => {
    await pSend('POST', '/logout').catch(() => {});
    forgetDevice();
    navigate('/equipe/connexion', { replace: true });
  };

  return (
    <div className="flex flex-col gap-4">
      <ECard className="flex-row items-center gap-4">
        <Avatar me={me} className="h-16 w-16 text-xl" />
        <div className="min-w-0">
          <p className="m-0 text-xl font-bold leading-tight">{me.first_name} {me.last_name}</p>
          <p className="m-0 text-sm text-[#5B6472]">{[me.position, me.company_name].filter(Boolean).join(' · ')}</p>
          <p className="m-0 text-sm text-[#5B6472]">Matricule {me.matricule}</p>
        </div>
      </ECard>

      <ECard>
        <div className="flex items-center justify-between"><h2 className="m-0 text-[17px] font-semibold">Ce mois-ci</h2><span className="text-sm text-[#5B6472]">{dateFr(me.today.day, { month: 'long' })}</span></div>
        <div className="grid grid-cols-3 gap-2">
          <Stat value={hoursTxt(m.overtime_minutes)} label="heures sup" tone="bg-[#EAF1FE] text-[#0B57D0]" />
          <Stat value={String(m.late_days)} label={m.late_days > 1 ? 'retards' : 'retard'} tone="bg-[#FEF0C7] text-[#B54708]" />
          <Stat value={String(m.absences)} label={m.absences > 1 ? 'absences' : 'absence'} tone={m.absences ? 'bg-[#FEE4E2] text-[#B42318]' : 'bg-[#DCFCE7] text-[#15803D]'} />
        </div>
        <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-[#5B6472]">
          <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold', ok ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#FEF0C7] text-[#B54708]')}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" />{ok ? 'Équilibré' : 'À rattraper'}
          </span>{verdict}
        </p>
      </ECard>

      <ECard className="gap-0 py-1">
        {items.map((it) => (
          <Link key={it.to} to={it.to} className="flex items-center gap-4 border-b border-[#F2F4F7] py-3.5 text-[#101828] no-underline">
            <it.icon className="h-6 w-6 shrink-0" />
            <div className="min-w-0 flex-1"><p className="m-0 text-[17px] font-semibold">{it.label}</p>{it.sub && <p className="m-0 text-sm text-[#5B6472]">{it.sub}</p>}</div>
            <ChevronRight className="h-4 w-4 text-[#98A2B3]" />
          </Link>
        ))}
        <button onClick={logout} className="flex items-center gap-4 py-3.5 text-left text-[17px] font-semibold text-[#B42318]"><LogOut className="h-6 w-6" />Se déconnecter</button>
      </ECard>
    </div>
  );
}
const Stat = ({ value, label, tone }: { value: string; label: string; tone: string }) => (
  <div className={cn('rounded-xl p-3', tone)}><p className="m-0 text-xl font-bold">{value}</p><p className="m-0 text-sm">{label}</p></div>
);

// Pages du portail employé, avec la barre de titre de l'application
export function MoiPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <ETopBar title={title} back="/equipe/moi" />
      <EmbeddedPortal.Provider value><div className="pb-4">{children}</div></EmbeddedPortal.Provider>
    </div>
  );
}

// ─── E4 · Notifications ─────────────────────────────────────────────────────
const NOTIF_LOOK: Record<EquipeNotif['kind'], ComponentType<{ className?: string }>> = {
  leave: CalendarDays, overtime: Clock, advance: Banknote, depense: Receipt, order: Truck, stock: Box, staff: ShoppingCart, cash: Banknote,
};
const NOTIF_TONE = { green: 'bg-[#DCFCE7] text-[#15803D]', red: 'bg-[#FEE4E2] text-[#B42318]', blue: 'bg-[#EAF1FE] text-[#0B57D0]', orange: 'bg-[#FEF0C7] text-[#B54708]' };

export function EquipeNotifications() {
  const { refreshUnread } = useEquipe();
  const navigate = useNavigate();
  const [rows, setRows] = useState<EquipeNotif[] | null>(null);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [, setTick] = useState(0);
  useEffect(() => { getNotifications().then(setRows).catch((e) => { toast.error(errMsg(e)); setRows([]); }); }, []);

  const readAll = () => { markNotifsSeen(); refreshUnread(); setTick((t) => t + 1); };
  const unread = (rows || []).filter(isUnread);
  const shown = onlyUnread ? unread : rows || [];
  const today = new Date().toDateString();
  const groups = [
    ['Aujourd\'hui', shown.filter((n) => new Date(n.at).toDateString() === today)],
    ['Plus tôt', shown.filter((n) => new Date(n.at).toDateString() !== today)],
  ] as const;

  return (
    <div>
      <ETopBar title="Notifications" back="/equipe" right={unread.length > 0 ? <button onClick={readAll} className="px-2 text-sm font-semibold text-[#0B57D0]">Tout marquer lu</button> : undefined} />
      <div className="mb-3 grid grid-cols-2 rounded-xl bg-[#E4E7EC] p-1">
        {[[false, 'Toutes'], [true, `Non lues (${unread.length})`]].map(([v, l]) => (
          <button key={String(v)} onClick={() => setOnlyUnread(v as boolean)} className={cn('h-10 rounded-lg text-[15px] font-semibold', onlyUnread === v ? 'bg-white text-[#101828] shadow-sm' : 'text-[#5B6472]')}>{l as string}</button>
        ))}
      </div>
      {!rows && <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>}
      {rows && shown.length === 0 && (
        <ECard className="items-center py-10 text-center"><CheckCircle2 className="h-10 w-10 text-[#15803D]" /><p className="m-0 font-semibold">{onlyUnread ? 'Tout est lu' : 'Aucune notification'}</p></ECard>
      )}
      {groups.map(([label, list]) => list.length > 0 && (
        <div key={label} className="mb-2">
          <h2 className="m-0 mb-2 mt-1 text-[15px] font-semibold">{label}</h2>
          <div className="flex flex-col gap-2.5">
            {list.map((n) => {
              const Icon = n.kind === 'leave' && n.tone === 'red' ? X : n.tone === 'green' && n.kind !== 'order' ? CheckCircle2 : NOTIF_LOOK[n.kind] || ShoppingCart;
              const fresh = isUnread(n);
              return (
                <button key={n.id} onClick={() => n.link && navigate(n.link)}
                  className={cn('flex items-start gap-3 rounded-2xl border p-4 text-left', fresh ? 'border-[#E4E7EC] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.05)]' : 'border-transparent bg-transparent')}>
                  <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', NOTIF_TONE[n.tone])}><Icon className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 font-semibold">{n.title}</p>
                    <p className="m-0 text-[15px] text-[#344054]">{n.body}</p>
                    <p className="m-0 mt-0.5 text-xs text-[#5B6472]">{ago(n.at)}</p>
                  </div>
                  {fresh && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[#0B57D0]" />}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
function ago(at: string) {
  const min = Math.round((Date.now() - new Date(at).getTime()) / 60000);
  if (min < 1) return 'À l\'instant';
  if (min < 60) return `Il y a ${min} min`;
  if (min < 24 * 60 && new Date(at).toDateString() === new Date().toDateString()) return `Il y a ${Math.round(min / 60)} h`;
  return new Date(at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Africa/Dakar' });
}

// ─── Ventes et Stock (phases 2 et 3) ────────────────────────────────────────
export function EquipeBientot({ title, what }: { title: string; what: string }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="m-0 text-2xl font-bold">{title}</h1>
      <ECard className="items-center py-10 text-center">
        <ShoppingCart className="h-10 w-10 text-[#0B57D0]" />
        <p className="m-0 text-lg font-semibold">Bientôt dans l'application</p>
        <p className="m-0 max-w-xs text-[15px] text-[#5B6472]">{what} arrive dans une prochaine mise à jour. En attendant, continuez avec l'administration web.</p>
      </ECard>
    </div>
  );
}
