import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { ArrowLeft, Banknote, Bell, Box, Camera, ClipboardList, Home, Loader2, Plus, Receipt, ShoppingCart, User, X } from 'lucide-react';
import { toast } from 'sonner';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { cn } from '@/lib/utils';
import { pGet, pSend, portalToken } from '@/lib/portail';
import { biometricAvailable, setupBackButton, setupStatusBar, verifyBiometric } from '@/lib/native';
import {
  biometricWanted, checkPin, firstName, forgetDevice, getNotifications, hasPin, isLocked, isUnread, markUnlocked, touchUnlocked, type EquipeMe,
} from '@/lib/equipe';
import { initials } from '@/pages/portail/PortailLayout';
import { PinPad } from './EquipePin';

// Même contexte que le portail ({ me, reload }) : ses pages s'affichent telles quelles dans « Moi »
export type EquipeCtx = { me: EquipeMe; reload: () => void; base: string; unread: number; refreshUnread: () => void };
export const useEquipe = () => useOutletContext<EquipeCtx>();

// Couleur d'avatar stable par personne
const AVATAR = ['bg-[#FCE7F3] text-[#9D174D]', 'bg-[#DCFCE7] text-[#15803D]', 'bg-[#EDE9FE] text-[#6D28D9]', 'bg-[#EAF1FE] text-[#0B57D0]', 'bg-[#FEF0C7] text-[#B54708]'];
export const avatarTone = (s: string) => AVATAR[[...s].reduce((t, c) => t + c.charCodeAt(0), 0) % AVATAR.length];

export function Avatar({ me, className }: { me: { first_name: string; last_name: string }; className?: string }) {
  return <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold', avatarTone(me.first_name + me.last_name), className)}>{initials(me)}</div>;
}

export default function EquipeLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [me, setMe] = useState<EquipeMe | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [locked, setLocked] = useState(isLocked());
  const [unread, setUnread] = useState(0);
  const [plus, setPlus] = useState(false);

  const reload = useCallback(() => {
    pGet<EquipeMe>('/me').then((m) => { setMe(m); setFailed(null); }).catch((e) => setFailed(e instanceof Error ? e.message : String(e)));
  }, []);
  const refreshUnread = useCallback(() => {
    getNotifications().then((n) => setUnread(n.filter(isUnread).length)).catch(() => {});
  }, []);

  useEffect(() => {
    setupStatusBar();
    setupBackButton();
    if (!portalToken()) return;
    reload();
    refreshUnread();
    const t = setInterval(() => { if (document.visibilityState === 'visible') { touchUnlocked(); refreshUnread(); } }, 30000);
    // Retour dans l'application : verrouillée après 2 minutes en arrière-plan
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        if (isLocked()) setLocked(true); else { touchUnlocked(); refreshUnread(); reload(); }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [reload, refreshUnread]);

  if (!portalToken()) return <Navigate to="/equipe/connexion" replace />;
  if (!hasPin()) return <Navigate to="/equipe/code" replace />;
  if (!me) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F4F6FA] p-6 text-center">
        {failed ? <><p className="m-0 font-semibold">{failed}</p><button className="text-sm font-semibold text-[#0B57D0]" onClick={reload}>Réessayer</button></> : <Loader2 className="h-7 w-7 animate-spin text-gray-400" />}
      </div>
    );
  }
  if (locked) return <LockScreen me={me} onUnlock={() => { markUnlocked(); setLocked(false); reload(); refreshUnread(); }} />;

  const tabs = [
    { to: '/equipe', label: 'Accueil', icon: Home, end: true, show: true },
    { to: '/equipe/ventes', label: 'Ventes', icon: ShoppingCart, show: me.can_work },
    { to: '/equipe/stock', label: 'Stock', icon: Box, show: me.can_work },
    { to: '/equipe/moi', label: 'Moi', icon: User, show: true },
  ].filter((t) => t.show);
  // Les écrans de détail ont leur propre barre de titre : pas d'en-tête ni de bouton « + »
  const path = pathname.replace(/\/$/, '');
  const root = ['/equipe', '/equipe/ventes', '/equipe/stock', '/equipe/moi'].includes(path);
  const header = path === '/equipe' || path === '/equipe/moi';
  // Parcours de vente (nouvelle vente, commande, facture…) : plein écran, sans barre d'onglets
  const flow = path.startsWith('/equipe/ventes/') || path.startsWith('/equipe/stock/') || path.startsWith('/equipe/depenses/');
  const showFab = me.can_work && root && path !== '/equipe/moi';

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-[#101828]">
      <div className="mx-auto flex min-h-screen max-w-md flex-col">
        {header && (
          <header className="sticky top-0 z-30 flex shrink-0 items-center gap-3 border-b border-[#E4E7EC] bg-white px-4 pb-2.5 pt-[calc(env(safe-area-inset-top)+10px)]">
            <Link to="/equipe/moi" className="no-underline"><Avatar me={me} /></Link>
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-[17px] font-bold leading-tight">{me.first_name} {me.last_name}</p>
              <p className="m-0 truncate text-xs text-[#5B6472]">{[me.position, me.company_name].filter(Boolean).join(' · ')}</p>
            </div>
            <Link to="/equipe/notifications" aria-label={`Notifications${unread ? ` (${unread} non lues)` : ''}`} className="relative flex h-10 w-10 items-center justify-center text-[#101828]">
              <Bell className="h-6 w-6" />
              {unread > 0 && <span className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-[#DC2626] px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}
            </Link>
          </header>
        )}

        <main className={cn('flex-1 px-4', flow ? 'pb-6' : 'pb-28', header ? 'pt-4' : root ? 'pt-[calc(env(safe-area-inset-top)+14px)]' : 'pt-0')}>
          <Outlet context={{ me, reload, base: '/equipe/moi', unread, refreshUnread } satisfies EquipeCtx} />
        </main>

        {showFab && (
          <button aria-label="Que voulez-vous faire ?" onClick={() => setPlus(true)}
            className="fixed bottom-[calc(84px+env(safe-area-inset-bottom))] right-5 z-30 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0B57D0] text-white shadow-lg active:scale-95">
            <Plus className="h-7 w-7" />
          </button>
        )}

        <nav hidden={flow} className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E4E7EC] bg-white pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex max-w-md gap-1 px-2 py-1.5">
            {tabs.map((t) => (
              <NavLink key={t.to} to={t.to} end={t.end}
                className={({ isActive }) => cn('flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-xs font-medium no-underline',
                  isActive ? 'bg-[#EAF1FE] font-semibold text-[#0B57D0]' : 'text-[#5B6472]')}>
                <t.icon className="h-6 w-6" />{t.label}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>

      <PlusSheet open={plus} onClose={() => setPlus(false)} go={(to) => { setPlus(false); navigate(to); }} />
    </div>
  );
}

// ─── E3 · Bouton « + » ──────────────────────────────────────────────────────
export const PLUS_ACTIONS: { label: string; hint: string; icon: typeof Plus; tone: string; to: string | null }[] = [
  { label: 'Nouvelle vente', hint: 'Client, articles, paiement', icon: ShoppingCart, tone: 'text-[#0B57D0]', to: '/equipe/ventes/nouvelle' },
  { label: 'Encaisser', hint: 'Une vente déjà enregistrée', icon: Banknote, tone: 'text-[#15803D]', to: '/equipe/ventes?tab=collect' },
  { label: 'Nouveau produit', hint: 'Photo, nom, prix', icon: Camera, tone: 'text-[#6D28D9]', to: '/equipe/stock/nouveau' },
  { label: 'Inventaire', hint: 'Compter le stock', icon: ClipboardList, tone: 'text-[#0F766E]', to: '/equipe/stock?vue=inventaires' },
  { label: 'Nouvelle dépense', hint: 'Envoyée au patron', icon: Receipt, tone: 'text-[#C2410C]', to: '/equipe/depenses/nouvelle' },
];
export const soon = () => toast.info('Bientôt dans l\'application. En attendant, faites-le depuis l\'administration web.');

function PlusSheet({ open, onClose, go }: { open: boolean; onClose: () => void; go: (to: string) => void }) {
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent>
        <div className="mx-auto w-full max-w-md px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
          <div className="flex items-center justify-between py-3">
            <DrawerTitle className="m-0 text-xl font-bold">Que voulez-vous faire ?</DrawerTitle>
            <DrawerDescription className="sr-only">Actions rapides</DrawerDescription>
            <button aria-label="Fermer" onClick={onClose} className="p-1"><X className="h-6 w-6" /></button>
          </div>
          {PLUS_ACTIONS.map((a) => (
            <button key={a.label} onClick={() => (a.to ? go(a.to) : (onClose(), soon()))}
              className="flex w-full items-center gap-4 border-t border-[#F2F4F7] py-3.5 text-left">
              <a.icon className={cn('h-6 w-6', a.tone)} />
              <span><span className={cn('block text-[17px] font-semibold', a.tone)}>{a.label}</span><span className="text-sm text-[#5B6472]">{a.hint}</span></span>
            </button>
          ))}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

// ─── E2 · Déverrouiller ─────────────────────────────────────────────────────
function LockScreen({ me, onUnlock }: { me: EquipeMe; onUnlock: () => void }) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [bio, setBio] = useState(false);

  const tryBio = useCallback(async () => {
    if (await verifyBiometric('Ouvrir RealTech')) onUnlock();
  }, [onUnlock]);
  useEffect(() => {
    biometricAvailable().then((ok) => {
      const on = ok && biometricWanted();
      setBio(on);
      if (on) tryBio();
    });
  }, [tryBio]);

  const relogin = async () => {
    await pSend('POST', '/logout').catch(() => {});
    forgetDevice();
    navigate('/equipe/connexion', { replace: true });
  };
  const done = async (pin: string) => {
    if (await checkPin(pin)) return onUnlock();
    const n = tries + 1;
    setTries(n);
    if (n >= 5) { toast.error('Trop d\'essais : reconnectez-vous avec votre code à 6 chiffres.'); return relogin(); }
    setError(`Code incorrect · ${5 - n} essai${5 - n > 1 ? 's' : ''} restant${5 - n > 1 ? 's' : ''}`);
  };

  return (
    <div className="flex min-h-screen flex-col items-center bg-[#F4F6FA] px-5 pb-6 pt-[calc(env(safe-area-inset-top)+48px)] text-center text-[#101828]">
      <Avatar me={me} className="h-20 w-20 text-2xl" />
      <h1 className="m-0 mt-5 text-2xl font-bold">Bonjour {firstName(me)}</h1>
      <p className="m-0 mb-6 mt-2 text-[15px] text-[#5B6472]">{bio ? 'Entrez votre code ou posez votre doigt' : 'Entrez votre code'}</p>
      <div className="mt-auto w-full"><PinPad onComplete={done} error={error} bio={bio} onBio={tryBio} /></div>
      <button onClick={relogin} className="mt-6 text-[15px] font-semibold text-[#0B57D0]">Ce n'est pas moi · se reconnecter</button>
    </div>
  );
}

// ─── Barre de titre des écrans de détail ────────────────────────────────────
export function ETopBar({ title, subtitle, back, right }: { title: string; subtitle?: ReactNode; back?: string; right?: ReactNode }) {
  const nav = useNavigate();
  return (
    <div className="sticky top-0 z-20 -mx-4 mb-3 flex items-center gap-2 border-b border-[#E4E7EC] bg-white px-2 pb-2.5 pt-[calc(env(safe-area-inset-top)+10px)]">
      <button aria-label="Retour" onClick={() => (back ? nav(back) : nav(-1))} className="flex h-10 w-10 items-center justify-center"><ArrowLeft className="h-6 w-6" /></button>
      <div className="min-w-0 flex-1">
        <h1 className="m-0 truncate text-lg font-bold leading-tight">{title}</h1>
        {subtitle && <p className="m-0 truncate text-xs text-[#5B6472]">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function ECard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-col gap-2.5 rounded-2xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.05)]', className)}>{children}</div>;
}
