import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, Fingerprint, Loader2, LogIn } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PORTAL_TOKEN, pSend, portalToken } from '@/lib/portail';
import { biometricAvailable, setupStatusBar } from '@/lib/native';
import { hasPin, setBiometricWanted, setPin } from '@/lib/equipe';
import { LockIcon, PinPad } from './EquipePin';
import logoRealtech from '../../../assets/logo_realtech.png';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ─── E1 · Connexion (une seule fois sur le téléphone) ───────────────────────
export default function EquipeLogin() {
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState(['', '', '', '', '', '']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => { setupStatusBar(); }, []);

  if (portalToken()) return <Navigate to={hasPin() ? '/equipe' : '/equipe/code'} replace />;

  const setDigit = (i: number, v: string) => {
    const d = v.replace(/\D/g, '');
    if (d.length > 1) { // code collé en une fois
      const next = d.slice(0, 6).split('');
      setCode([...next, ...Array(6 - next.length).fill('')]);
      boxes.current[Math.min(next.length, 5)]?.focus();
      return;
    }
    const next = [...code];
    next[i] = d;
    setCode(next);
    if (d && i < 5) boxes.current[i + 1]?.focus();
  };
  const full = code.join('');
  const digits = phone.replace(/\D/g, '');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (digits.length < 9) return setError('Entrez votre numéro de téléphone');
    if (full.length !== 6) return setError('Entrez les 6 chiffres de votre code');
    setBusy(true); setError(null);
    try {
      const r = await pSend<{ token: string }>('POST', '/login', { phone: digits.length === 9 ? `221${digits}` : digits, code: full, remember: true });
      localStorage.setItem(PORTAL_TOKEN, r.token);
      navigate('/equipe/code', { replace: true });
    } catch (err) {
      setError(errMsg(err));
      setCode(['', '', '', '', '', '']);
      boxes.current[0]?.focus();
    } finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-screen flex-col items-center bg-white px-6 pb-8 pt-12 text-[#101828]">
      <img src={logoRealtech} alt="RealTech" className="h-14 object-contain" />
      <h1 className="m-0 mt-8 text-3xl font-bold">Bienvenue</h1>
      <p className="m-0 mt-3 max-w-xs text-center text-[15px] leading-relaxed text-[#5B6472]">Connectez-vous une seule fois. Ensuite, l'application s'ouvre directement.</p>

      <form onSubmit={submit} className="mt-8 flex w-full max-w-sm flex-col gap-5">
        <label className="flex flex-col gap-2 text-sm font-semibold text-[#344054]">Mon numéro de téléphone
          <div className="flex h-14 overflow-hidden rounded-xl border border-[#D0D5DD] focus-within:border-[#0B57D0]">
            <span className="flex items-center bg-[#F2F4F7] px-4 font-semibold">+221</span>
            <input inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d ]/g, '').slice(0, 14))}
              placeholder="77 000 00 00" className="min-w-0 flex-1 px-4 text-lg font-semibold outline-none" />
          </div>
        </label>
        <div className="flex flex-col gap-2 text-sm font-semibold text-[#344054]">Mon code personnel (6 chiffres)
          <div className="flex justify-between gap-2">
            {code.map((d, i) => (
              <input key={i} ref={(el) => { boxes.current[i] = el; }} value={d ? '•' : ''} inputMode="numeric" autoComplete="one-time-code" aria-label={`Chiffre ${i + 1}`}
                onChange={(e) => setDigit(i, e.target.value.replace('•', ''))}
                onKeyDown={(e) => { if (e.key === 'Backspace' && !code[i] && i > 0) { boxes.current[i - 1]?.focus(); setDigit(i - 1, ''); } }}
                className={cn('h-14 w-full min-w-0 rounded-xl border text-center text-2xl font-bold outline-none focus:border-2 focus:border-[#0B57D0]', error ? 'border-[#FDA29B]' : 'border-[#D0D5DD]')} />
            ))}
          </div>
        </div>
        {error && <p className="m-0 rounded-xl bg-[#FEF3F2] p-3 text-sm font-semibold text-[#B42318]">{error}</p>}
        <button type="submit" disabled={busy} className="flex h-14 items-center justify-center gap-2 rounded-xl bg-[#0B57D0] text-lg font-semibold text-white disabled:opacity-60">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <LogIn className="h-5 w-5" />}Se connecter
        </button>
        <button type="button" onClick={() => setForgot(!forgot)} className="text-[15px] font-semibold text-[#0B57D0]">J'ai oublié mon code</button>
        <p className={cn('m-0 text-center text-sm text-[#5B6472]', forgot && 'rounded-xl bg-[#EAF1FE] p-3 text-[#0B57D0]')}>
          {forgot ? 'Demandez au patron de vous renvoyer un nouveau code : il le fait depuis votre fiche, vous le recevez sur WhatsApp.' : 'Le patron vous renverra votre code sur WhatsApp.'}
        </p>
      </form>
    </div>
  );
}

// ─── E2 · Choisir un code de déverrouillage ─────────────────────────────────
export function EquipeCode() {
  const navigate = useNavigate();
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bio, setBio] = useState(false);
  useEffect(() => { biometricAvailable().then(setBio); }, []);
  if (!portalToken()) return <Navigate to="/equipe/connexion" replace />;

  const done = async (pin: string) => {
    if (!first) { setFirst(pin); setError(null); return; }
    if (pin !== first) { setFirst(null); setError('Les deux codes sont différents. Recommencez.'); return; }
    await setPin(pin);
    navigate('/equipe', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6FA] text-[#101828]">
      <div className="flex items-center gap-2 border-b border-[#E4E7EC] bg-white px-2 py-3">
        {first ? <button aria-label="Retour" onClick={() => setFirst(null)} className="flex h-10 w-10 items-center justify-center"><ArrowLeft className="h-5 w-5" /></button> : <span className="w-3" />}
        <h1 className="m-0 text-lg font-bold">Sécuriser l'application</h1>
      </div>
      <div className="flex flex-1 flex-col items-center px-5 pb-6 pt-8 text-center">
        <LockIcon />
        <h2 className="m-0 mt-4 text-2xl font-bold">{first ? 'Confirmez votre code' : 'Choisissez un code à 4 chiffres'}</h2>
        <p className="m-0 mb-6 mt-2 text-[15px] text-[#5B6472]">Il ouvrira l'application à chaque retour. Plus besoin du code à 6 chiffres.</p>
        <div className="mt-auto w-full"><PinPad key={first || 'first'} onComplete={done} error={error} /></div>
        {bio && (
          <button onClick={async () => { setBiometricWanted(true); setError(first ? null : 'Choisissez quand même un code : il sert si l\'empreinte échoue.'); }}
            className="mt-5 flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-xl border border-[#0B57D0] font-semibold text-[#0B57D0]">
            <Fingerprint className="h-5 w-5" />Utiliser mon empreinte à la place
          </button>
        )}
      </div>
    </div>
  );
}
