import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Clock, Eye, EyeOff, FileText, Loader2, LogIn, Phone, Lock } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { PORTAL_TOKEN, pSend } from '@/lib/portail';
import logoRealtech from '../../../assets/logo_realtech.png';

export default function PortailLogin() {
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await pSend<{ token: string }>('POST', '/login', { phone, code, remember });
      localStorage.setItem(PORTAL_TOKEN, r.token);
      navigate('/portail', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6FA] lg:flex-row">
      <aside className="flex flex-col justify-between bg-gradient-to-br from-[#0F1B3D] via-[#1E3A8A] to-[#0B57D0] p-8 text-white lg:w-1/2 lg:p-12">
        <div className="flex items-center gap-3">
          <img src={logoRealtech} alt="" className="h-10 rounded bg-white p-1" />
          <span className="text-sm font-semibold uppercase tracking-widest text-blue-100">Espace employé</span>
        </div>
        <div className="my-8 lg:my-0">
          <h1 className="text-3xl font-bold lg:text-4xl">Votre espace employé</h1>
          <p className="mt-3 max-w-md text-blue-100">Pointez votre arrivée, demandez un congé ou une avance et retrouvez vos bulletins de paie, depuis votre téléphone ou un ordinateur.</p>
          <ul className="mt-6 hidden space-y-3 sm:block">
            {[[Clock, 'Pointage en un geste'], [CalendarDays, 'Congés et heures sup suivis en direct'], [FileText, 'Bulletins en PDF, mois par mois']].map(([Icon, t]) => {
              const I = Icon as typeof Clock;
              return <li key={t as string} className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/15"><I className="h-4 w-4" /></span>{t as string}</li>;
            })}
          </ul>
        </div>
        <p className="hidden text-xs text-blue-200 lg:block">RealTech Holding · Dakar, Sénégal</p>
      </aside>

      <main className="flex flex-1 items-start justify-center p-5 lg:items-center">
        <form onSubmit={submit} className="-mt-6 w-full max-w-sm rounded-2xl border bg-white p-6 shadow-lg lg:mt-0">
          <h2 className="text-2xl font-bold text-gray-900">Connexion</h2>
          <p className="text-sm text-gray-500">Entrez votre numéro et votre code personnel.</p>

          <label className="mt-5 block text-sm font-semibold text-gray-700">Numéro de téléphone</label>
          <div className="mt-1.5 flex items-center gap-2 rounded-xl border px-3 focus-within:ring-2 focus-within:ring-blue-500">
            <Phone className="h-4 w-4 text-gray-400" />
            <input className="h-12 min-w-0 flex-1 bg-transparent outline-none" inputMode="tel" autoComplete="tel" placeholder="77 000 00 00" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>

          <label className="mt-4 block text-sm font-semibold text-gray-700">Code personnel</label>
          <div className="mt-1.5 flex items-center gap-2 rounded-xl border px-3 focus-within:ring-2 focus-within:ring-blue-500">
            <Lock className="h-4 w-4 text-gray-400" />
            <input className="h-12 min-w-0 flex-1 bg-transparent tracking-[0.3em] outline-none" type={show ? 'text' : 'password'} inputMode="numeric" autoComplete="current-password"
              maxLength={8} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Masquer le code' : 'Afficher le code'} className="text-gray-400">
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700"><Checkbox checked={remember} onCheckedChange={(v) => setRemember(!!v)} />Rester connecté</label>
            <button type="button" className="text-sm font-semibold text-blue-700" onClick={() => setForgot((f) => !f)}>Code oublié ?</button>
          </div>
          {forgot && <p className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">Demandez un nouveau code à l'administration : il vous sera envoyé par WhatsApp.</p>}
          {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

          <button type="submit" disabled={busy || phone.replace(/\D/g, '').length < 9 || code.length < 4}
            className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0B57D0] font-semibold text-white disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}Se connecter
          </button>
          <p className="mt-4 text-center text-xs text-gray-500">Pas encore de code ? Demandez-le à l'administration, il vous sera envoyé par WhatsApp.</p>
        </form>
      </main>
    </div>
  );
}
