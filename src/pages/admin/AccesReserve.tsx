import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2, Lock, LogOut, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE, apiFetch } from '@/lib/api';
import logoRealtech from '../../../assets/logo_realtech.png';

// ─────────────────────────────────────────────────────────────────────────────
// W12 · Accès refusé à l'administration web.
// L'administration est réservée au gestionnaire : un employé qui ouvre encore
// /admin est invité à installer l'application RealTech sur son téléphone.
// ─────────────────────────────────────────────────────────────────────────────

type Me = { name?: string | null; email?: string | null };
export type AppInfo = { available: boolean; size?: number; apk_url: string; page_url: string; min_android?: number };

export const apkSize = (n?: number) => (n ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo` : '');
const initials = (s?: string | null) => (s || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');

export function useAppInfo() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    apiFetch('/api/app/equipe').then((r) => (r.ok ? r.json() : null)).then(setInfo).catch(() => setInfo(null));
  }, []);
  return info;
}

export default function AccesReserve({ user }: { user?: Me | null }) {
  const [me, setMe] = useState<Me | null>(user ?? null);
  const [sending, setSending] = useState(false);
  const info = useAppInfo();
  const token = typeof window !== 'undefined' ? localStorage.getItem('sessionToken') : null;

  useEffect(() => {
    if (user || !token) return;
    apiFetch('/api/users/me', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null)).then((d) => d?.user && setMe(d.user)).catch(() => {});
  }, [user, token]);

  const logout = async () => {
    await apiFetch('/api/users/logout', { method: 'POST' }).catch(() => {});
    localStorage.removeItem('sessionToken');
    window.location.href = '/admin/sama_page_de_connection';
  };

  const sendWhatsApp = async () => {
    setSending(true);
    try {
      const r = await apiFetch('/api/app/equipe/whatsapp', { method: 'POST', headers: { Authorization: `Bearer ${token || ''}` } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Envoi impossible");
      toast.success('Lien envoyé sur votre WhatsApp', { description: d.phone_end ? `Numéro se terminant par ${d.phone_end}` : undefined });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6FA] text-[#101828]">
      <header className="flex items-center gap-3 border-b border-[#E4E7EC] bg-white px-4 py-3 sm:px-8">
        <img src={logoRealtech} alt="RealTech" className="h-10 object-contain sm:h-12" />
        <div className="flex-1" />
        {me?.name && (
          <div className="hidden items-center gap-3 sm:flex">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-[#FCE7F3] text-sm font-bold text-[#9D174D]">{initials(me.name)}</span>
            <span className="font-semibold">{me.name}</span>
          </div>
        )}
        {token && (
          <button onClick={logout} className="inline-flex items-center gap-2 rounded-xl border border-[#0B57D0] px-3 py-2 text-sm font-semibold text-[#0B57D0] hover:bg-[#EAF1FE] sm:px-4">
            <LogOut className="h-4 w-4" /> Se déconnecter
          </button>
        )}
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-6 sm:py-12">
        <div className="grid w-full max-w-4xl gap-8 rounded-3xl border border-[#E4E7EC] bg-white p-6 sm:p-10 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#FEE4E2] text-[#B42318]"><Lock className="h-7 w-7" /></span>
            <h1 className="m-0 mt-5 text-2xl font-bold leading-tight sm:text-4xl">L'administration est réservée au gestionnaire</h1>
            <p className="mt-4 text-base leading-relaxed text-[#475467] sm:text-lg">
              Utilisez l'application RealTech sur votre téléphone.
              {me?.name && <> Votre compte : <b className="text-[#101828]">{me.name}</b>.</>}
              {' '}Ventes, encaissements, stock, dépenses, congés et bulletins s'y trouvent.
            </p>
            <ul className="mt-5 space-y-3 p-0 text-base">
              {['Même numéro, même code', 'Gros boutons, une action par écran', 'Facture envoyée sur WhatsApp en un geste'].map((t) => (
                <li key={t} className="flex list-none items-center gap-3"><CheckCircle2 className="h-5 w-5 shrink-0 text-[#15803D]" />{t}</li>
              ))}
            </ul>
            <div className="mt-7 flex flex-col items-start gap-3">
              {info?.available ? (
                <a href={info.apk_url} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B57D0] px-4 py-3.5 sm:w-auto sm:px-5 text-[15px] sm:text-base font-semibold text-white hover:bg-[#0A4DB8]">
                  <Download className="h-5 w-5 shrink-0" /> <span className="whitespace-nowrap">Télécharger pour Android</span> {info.size ? <span className="hidden whitespace-nowrap font-normal opacity-80 sm:inline">· {apkSize(info.size)}</span> : null}
                </a>
              ) : (
                <span className="rounded-xl bg-[#F2F4F7] px-4 py-3 text-sm text-[#5B6472]">Le téléchargement arrive bientôt : demandez l'application au gestionnaire.</span>
              )}
              {token && (
                <button onClick={sendWhatsApp} disabled={sending} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#0B57D0] px-4 py-3.5 sm:w-auto sm:px-5 text-[15px] sm:text-base font-semibold text-[#0B57D0] hover:bg-[#EAF1FE] disabled:opacity-60">
                  {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <MessageCircle className="h-5 w-5 shrink-0" />} <span className="whitespace-nowrap">Envoyer le lien sur mon WhatsApp</span>
                </button>
              )}
            </div>
            <p className="mt-6 text-sm text-[#5B6472]">Vous pensez avoir besoin de cet accès ? Demandez au gestionnaire.</p>
          </div>

          <div className="hidden rounded-3xl bg-[#F4F6FA] p-6 text-center md:block">
            <img src={`${API_BASE}/api/app/equipe-qr.svg`} alt="QR code de téléchargement" className="mx-auto h-52 w-52 rounded-xl bg-white p-3" />
            <p className="m-0 mt-4 font-semibold">Scannez avec votre téléphone</p>
            <p className="m-0 mt-1 text-sm text-[#5B6472]">Android {info?.min_android || 8} ou plus récent</p>
          </div>
        </div>
      </main>
    </div>
  );
}
