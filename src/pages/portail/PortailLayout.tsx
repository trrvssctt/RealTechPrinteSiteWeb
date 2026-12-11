import { createContext, useCallback, useContext, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useNavigate, useOutletContext } from 'react-router-dom';
import { CalendarDays, Coins, FileText, FileWarning, FolderOpen, Home, Loader2, LogOut, Send, Timer, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PORTAL_TOKEN, pGet, pSend, portalToken, type PortalMe } from '@/lib/portail';
import { setupStatusBar } from '@/lib/native';
import logoRealtech from '../../../assets/logo_realtech.png';

export type PortalCtx = { me: PortalMe; reload: () => void; base?: string };
// Pages affichées dans l'application des employés : sa barre de titre remplace le grand titre
export const EmbeddedPortal = createContext(false);
export const usePortal = () => useOutletContext<PortalCtx>();

const MENU = [
  { to: '/portail', label: 'Accueil', icon: Home, end: true },
  { to: '/portail/conges', label: 'Mes congés', icon: CalendarDays },
  { to: '/portail/justifier', label: 'Justifier une absence', icon: FileWarning },
  { to: '/portail/heures-sup', label: 'Heures supplémentaires', icon: Timer },
  { to: '/portail/avance', label: 'Avance sur salaire', icon: Coins },
  { to: '/portail/bulletins', label: 'Mes bulletins', icon: FileText },
  { to: '/portail/documents', label: 'Documents et contrat', icon: FolderOpen },
  { to: '/portail/profil', label: 'Mon profil', icon: User },
];
const TABS = [
  { to: '/portail', label: 'Accueil', icon: Home, end: true },
  { to: '/portail/conges', label: 'Congés', icon: CalendarDays },
  { to: '/portail/demandes', label: 'Demandes', icon: Send },
  { to: '/portail/bulletins', label: 'Bulletins', icon: FileText },
  { to: '/portail/profil', label: 'Profil', icon: User },
];

export const initials = (me: { first_name: string; last_name: string }) => `${me.first_name[0] || ''}${me.last_name[0] || ''}`.toUpperCase();

/** Espace employé : accès par téléphone + code personnel, distinct de l'admin. */
export default function PortailLayout() {
  const navigate = useNavigate();
  const [me, setMe] = useState<PortalMe | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const reload = useCallback(() => {
    pGet<PortalMe>('/me').then(setMe).catch((e) => setFailed(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(() => {
    setupStatusBar();
    if (portalToken()) reload();
  }, [reload]);

  if (!portalToken()) return <Navigate to="/portail/connexion" replace />;
  if (!me) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F4F6FA] p-6 text-center">
        {failed ? <><p className="font-semibold">{failed}</p><button className="text-sm font-semibold text-blue-700" onClick={reload}>Réessayer</button></> : <Loader2 className="h-7 w-7 animate-spin text-gray-400" />}
      </div>
    );
  }

  const logout = async () => {
    await pSend('POST', '/logout').catch(() => {});
    localStorage.removeItem(PORTAL_TOKEN);
    navigate('/portail/connexion', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-[#101828]">
      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-white px-4 pt-[env(safe-area-inset-top)] lg:px-6">
        <img src={logoRealtech} alt="RealTech Holding" className="h-10 w-[100px] object-contain object-left" />
        <span className="hidden text-sm text-gray-500 lg:inline">Portail employé</span>
        <div className="flex-1" />
        <div className="hidden text-right lg:block">
          <p className="text-sm font-semibold">{me.first_name} {me.last_name}</p>
          <p className="text-xs text-gray-500">{[me.position, me.company_name].filter(Boolean).join(' · ')}</p>
        </div>
        <Link to="/portail/profil" className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700 no-underline">{initials(me)}</Link>
      </header>

      <div className="flex">
        <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-60 shrink-0 flex-col justify-between border-r bg-white p-3 lg:flex">
          <nav className="space-y-1">
            {MENU.map((m) => (
              <NavLink key={m.to} to={m.to} end={m.end}
                className={({ isActive }) => cn('flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm no-underline', isActive ? 'bg-blue-50 font-semibold text-blue-700' : 'text-gray-700 hover:bg-gray-50')}>
                <m.icon className="h-5 w-5" />{m.label}
              </NavLink>
            ))}
          </nav>
          <button onClick={logout} className="flex items-center gap-3 rounded-lg border-t px-3 py-3 text-sm text-gray-700 hover:bg-gray-50"><LogOut className="h-5 w-5" />Déconnexion</button>
        </aside>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-5 lg:px-8 lg:pb-10">
          <Outlet context={{ me, reload } satisfies PortalCtx} />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className="mx-auto flex max-w-md">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end}
              className={({ isActive }) => cn('flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium no-underline', isActive ? 'text-[#0B57D0]' : 'text-[#5B6472]')}>
              <t.icon className="h-5 w-5" />{t.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

// ─── Éléments communs du portail ─────────────────────────────────────────────
export function PCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rounded-2xl border bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]', className)}>{children}</div>;
}
export function PTitle({ icon: Icon, title, subtitle, action }: { icon?: ComponentType<{ className?: string }>; title: string; subtitle?: ReactNode; action?: ReactNode }) {
  const embedded = useContext(EmbeddedPortal);
  if (embedded) {
    return subtitle || action ? (
      <div className="mb-4 flex items-center justify-between gap-3">
        {subtitle ? <p className="m-0 text-sm text-gray-500">{subtitle}</p> : <span />}
        {action}
      </div>
    ) : null;
  }
  return (
    <div className="mb-5 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        {Icon && <div className="hidden h-12 w-12 items-center justify-center rounded-xl bg-[#0B57D0] text-white sm:flex"><Icon className="h-6 w-6" /></div>}
        <div>
          <h1 className="text-2xl font-bold">{title}</h1>
          {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}
export function PLogout() {
  const navigate = useNavigate();
  return (
    <button
      onClick={async () => { await pSend('POST', '/logout').catch(() => {}); localStorage.removeItem(PORTAL_TOKEN); navigate('/portail/connexion', { replace: true }); }}
      className="flex w-full items-center justify-center gap-2 rounded-xl border bg-white py-3 text-sm font-semibold text-red-700"
    >
      <LogOut className="h-4 w-4" />Déconnexion
    </button>
  );
}
