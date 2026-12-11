import { useEffect, useState } from 'react';
import { Delete, Fingerprint, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Pavé numérique à 4 chiffres (choix du code et déverrouillage). */
export function PinPad({ onComplete, error, bio, onBio, disabled }: {
  onComplete: (pin: string) => void; error?: string | null; bio?: boolean; onBio?: () => void; disabled?: boolean;
}) {
  const [pin, setPin] = useState('');
  useEffect(() => { if (error) setPin(''); }, [error]);
  const press = (d: string) => {
    if (disabled || pin.length >= 4) return;
    const next = pin + d;
    setPin(next);
    if (next.length === 4) setTimeout(() => { onComplete(next); setPin(''); }, 120);
  };
  const key = 'flex h-14 items-center justify-center rounded-2xl bg-white text-2xl font-semibold text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.06)] active:bg-[#EAF1FE]';
  return (
    <div className="flex w-full flex-col items-center gap-6">
      <div className="flex gap-4">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn('h-4 w-4 rounded-full border-2', i < pin.length ? 'border-[#0B57D0] bg-[#0B57D0]' : 'border-[#98A2B3]')} />
        ))}
      </div>
      <p className={cn('m-0 h-5 text-sm font-semibold text-[#B42318]', !error && 'invisible')}>{error || '.'}</p>
      <div className="grid w-full max-w-xs grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" className={key} onClick={() => press(d)}>{d}</button>)}
        {bio ? (
          <button type="button" aria-label="Empreinte" className={cn(key, 'bg-[#EAF1FE] text-[#0B57D0]')} onClick={onBio}><Fingerprint className="h-7 w-7" /></button>
        ) : <span />}
        <button type="button" className={key} onClick={() => press('0')}>0</button>
        <button type="button" aria-label="Effacer" className={key} onClick={() => setPin(pin.slice(0, -1))}><Delete className="h-6 w-6" /></button>
      </div>
    </div>
  );
}

export const LockIcon = () => (
  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EAF1FE] text-[#0B57D0]"><Lock className="h-7 w-7" /></div>
);
