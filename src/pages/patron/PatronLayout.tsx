import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { Bell, Building2, CheckSquare, Home, Loader2, MoreHorizontal, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiFetch } from '@/lib/api';
import { mGet } from '@/lib/patron';
import { rhGet } from '@/lib/rh';
import { achatsGet } from '@/lib/achats';
import { setupBackButton, setupPush, setupStatusBar } from '@/lib/native';
import logoRealtech from '../../../assets/logo_realtech.png';

type Me = { id: string; name: string | null; email: string; roles: string[]; web_admin?: boolean };
export type PatronCtx = { me: Me; unread: number; refreshUnread: () => void; pending: number; refreshPending: () => void };
export const usePatron = () => useOutletContext<PatronCtx>();

const TABS = [
  { to: '/patron', label: 'Accueil', icon: Home, end: true },
  { to: '/patron/rh', label: 'RH', icon: Users, also: ['/patron/equipe', '/patron/depenses', '/patron/livraison'] },
  { to: '/patron/immobilier', label: 'Immobilier', icon: Building2 },
  { to: '/patron/valider', label: 'Valider', icon: CheckSquare, badge: true },
  { to: '/patron/plus', label: 'Plus', icon: MoreHorizontal },
];

/**
 * Application du patron (mobile) : en-tête, barre d'onglets en bas, accès réservé
 * aux administrateurs. Chargée telle quelle dans l'application Android.
 */
export default function PatronLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'login' | 'forbidden'>('loading');
  const [unread, setUnread] = useState(0);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    setupStatusBar();
    setupBackButton();
    if (!localStorage.getItem('sessionToken')) return setState('login');
    apiFetch('/api/users/me')
      .then(async (r) => {
        if (!r.ok) return setState('login');
        const u = (await r.json()).user;
        const roles = (u?.roles || []).map((x: unknown) => String(x || '').toLowerCase());
        setMe({ ...u, roles });
        setState(roles.includes('admin') ? 'ok' : 'forbidden');
      })
      .catch(() => setState('login'));
  }, []);

  const refreshUnread = useCallback(() => {
    mGet<{ data: { unread: number } }>('/feed/unread').then((r) => setUnread(r.data.unread)).catch(() => {});
  }, []);

  // Demandes RH et bons de commande à valider (badge de l'onglet « Valider »)
  const refreshPending = useCallback(() => {
    Promise.all([
      rhGet<{ pending: { total: number } }>('/dashboard').then((d) => d.pending.total).catch(() => 0),
      achatsGet<{ orders: { to_validate: number } }>('/summary').then((d) => d.orders.to_validate).catch(() => 0),
      apiFetch('/api/admin/demandes').then((r) => (r.ok ? r.json() : { data: [] })).then((j) => (j.data || []).length).catch(() => 0),
    ]).then(([a, b, c]) => setPending(a + b + c));
  }, []);

  // Badges : au démarrage, toutes les minutes et au retour dans l'app
  useEffect(() => {
    if (state !== 'ok') return;
    refreshUnread();
    refreshPending();
    const t = setInterval(() => { refreshUnread(); refreshPending(); }, 60000);
    const onVis = () => document.visibilityState === 'visible' && (refreshUnread(), refreshPending());
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [state, refreshUnread, refreshPending]);

  // Notifications push (application Android uniquement) : toucher une
  // notification ouvre le fil d'activité
  useEffect(() => {
    if (state !== 'ok') return;
    setupPush((data) => {
      refreshUnread();
      refreshPending();
      const t = data.type || '';
      navigate(/^hr\.(leave|justification|overtime|advance)_requested$/.test(t) ? '/patron/valider'
        : t.startsWith('hr.') ? '/patron/rh'
          : data.company === 'albouraq' && t.startsWith('immo.') ? '/patron/immobilier' : '/patron/activite');
    }).catch((e) => console.warn('[Push]', e));
  }, [state, navigate, refreshUnread, refreshPending]);

  if (state === 'loading') {
    return <div className="flex min-h-screen items-center justify-center bg-[#F4F6FA]"><Loader2 className="h-7 w-7 animate-spin text-gray-400" /></div>;
  }
  if (state === 'login') return <Navigate to={`/admin/sama_page_de_connection?next=${encodeURIComponent(pathname)}`} replace />;
  if (state === 'forbidden' || !me) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F4F6FA] p-6 text-center">
        <p className="text-lg font-semibold text-gray-900">Accès réservé à l'administrateur</p>
        <p className="text-sm text-gray-500">Cette application est destinée au gérant. Les employés ont leur propre application.</p>
        <Link to="/equipe" className="text-sm font-semibold text-[#0B57D0]">Ouvrir l'application des employés</Link>
      </div>
    );
  }

  const initial = (me.name || me.email || 'A').trim()[0]?.toUpperCase();
  return (
    <div className="min-h-screen bg-[#F4F6FA] text-[#101828]">
      <div className="mx-auto flex min-h-screen max-w-md flex-col">
        <header className="sticky top-0 z-30 flex h-[60px] shrink-0 items-center gap-1 border-b border-[#E4E7EC] bg-white px-3 pl-4 pt-[env(safe-area-inset-top)]">
          <img src={logoRealtech} alt="RealTech Holding" className="h-10 w-[100px] object-contain object-left" />
          <div className="flex-1" />
          <Link to="/patron/activite" aria-label={`Notifications${unread ? ` (${unread} nouvelles)` : ''}`} className="relative inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-[#101828]">
            <Bell className="h-5 w-5" />
            {unread > 0 && <span className="absolute right-[9px] top-2 h-2 w-2 rounded-full border-2 border-white bg-[#DC2626]" />}
          </Link>
          <div className="mx-1.5 h-6 w-px bg-[#E4E7EC]" />
          <Link to="/patron/plus" aria-label="Profil" className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#3B82F6] to-[#4F46E5] text-sm font-semibold text-white no-underline">
            {initial}
          </Link>
        </header>

        <main className="flex-1 px-4 pb-24 pt-4">
          <Outlet context={{ me, unread, refreshUnread, pending, refreshPending } satisfies PatronCtx} />
        </main>

        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E4E7EC] bg-white pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex max-w-md">
            {TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) => cn(
                  'relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium no-underline',
                  isActive || ('also' in t && t.also?.some((p) => pathname.startsWith(p))) ? 'text-[#0B57D0]' : 'text-[#5B6472]',
                )}
              >
                <t.icon className="h-5 w-5" />
                {t.label}
                {t.badge && pending > 0 && (
                  <span className="absolute left-1/2 top-1 ml-1.5 min-w-[18px] rounded-full bg-[#DC2626] px-1 text-center text-[10px] font-bold leading-[18px] text-white">
                    {pending > 99 ? '99+' : pending}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}

// ─── Éléments communs ────────────────────────────────────────────────────────
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-col gap-2.5 rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.05)]', className)}>{children}</div>;
}

export function CardTitle({ icon: Icon, tone = 'blue', title, action }: {
  icon: ComponentType<{ className?: string }>; tone?: 'blue' | 'green' | 'gold' | 'red' | 'violet'; title: string; action?: ReactNode;
}) {
  const tones = {
    blue: 'bg-[#EAF1FE] text-[#0B57D0]', green: 'bg-[#DCFCE7] text-[#15803D]', gold: 'bg-[#FBF3E2] text-[#B8892B]',
    red: 'bg-[#FEE4E2] text-[#B42318]', violet: 'bg-[#EDE9FE] text-[#6D28D9]',
  };
  return (
    <div className="flex items-center gap-2.5">
      <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', tones[tone])}><Icon className="h-4 w-4" /></div>
      <h2 className="m-0 flex-1 text-sm font-semibold">{title}</h2>
      {action}
    </div>
  );
}

export function Trend({ value, suffix = '' }: { value: number | null; suffix?: string }) {
  if (value === null) return null;
  const up = value >= 0;
  return <span className={cn('text-xs font-semibold', up ? 'text-[#15803D]' : 'text-[#B42318]')}>{up ? '▲' : '▼'} {Math.abs(value)} %{suffix}</span>;
}

export function PageTitle({ title, subtitle, right }: { title: string; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-2">
      <div>
        {subtitle && <span className="text-xs text-[#5B6472]">{subtitle}</span>}
        <h1 className="m-0 text-[22px] font-bold leading-tight">{title}</h1>
      </div>
      {right}
    </div>
  );
}

export const Muted = ({ children }: { children: ReactNode }) => <span className="text-xs text-[#5B6472]">{children}</span>;
