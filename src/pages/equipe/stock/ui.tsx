// Briques communes des écrans de stock (maquettes E16 à E23)
import { useEffect, useRef, useState } from 'react';
import { Box, Camera, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { stockState, type StockTone } from '@/lib/equipe';
import { Sheet } from '../ventes/ui';
import { inputCls } from '../ventes/EquipeClient';

const THUMB = ['bg-[#EAF1FE] text-[#0B57D0]', 'bg-[#DCFCE7] text-[#15803D]', 'bg-[#EDE9FE] text-[#6D28D9]', 'bg-[#FEF0C7] text-[#B54708]', 'bg-[#E0F2FE] text-[#0369A1]'];
const toneOf = (s: string) => THUMB[[...s].reduce((t, c) => t + c.charCodeAt(0), 0) % THUMB.length];

/** Photo du produit, ou pictogramme coloré s'il n'en a pas. */
export function ProductThumb({ name, url, className }: { name: string; url: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (url && !broken) return <img src={url} alt="" onError={() => setBroken(true)} className={cn('h-14 w-14 shrink-0 rounded-xl bg-white object-cover', className)} />;
  return <span className={cn('flex h-14 w-14 shrink-0 items-center justify-center rounded-xl', toneOf(name), className)}><Box className="h-6 w-6" /></span>;
}

const PILL: Record<StockTone, string> = {
  green: 'bg-[#DCFCE7] text-[#15803D]', orange: 'bg-[#FEF0E6] text-[#C2410C]', red: 'bg-[#FEE4E2] text-[#B42318]',
};
export function StockPill({ p }: { p: { stock: number; threshold: number } }) {
  const st = stockState(p);
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold', PILL[st.tone])}><span className="h-1.5 w-1.5 rounded-full bg-current" />{st.label}</span>;
}

// ─── Scanner de code-barres ─────────────────────────────────────────────────
// Lecture par la caméra (BarcodeDetector, présent sur Chrome Android) ;
// sinon saisie du code à la main.
type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
const detectorCtor = () => (window as unknown as { BarcodeDetector?: new (o?: unknown) => Detector }).BarcodeDetector;

export function ScanButton({ onCode, label, className }: { onCode: (code: string) => void; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label="Scanner un code-barres" onClick={() => setOpen(true)} className={className || 'flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-2xl border border-[#E4E7EC] bg-white'}>
        <Camera className="h-5 w-5" />{label}
      </button>
      <ScannerSheet open={open} onClose={() => setOpen(false)} onCode={(c) => { setOpen(false); onCode(c); }} />
    </>
  );
}

function ScannerSheet({ open, onClose, onCode }: { open: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'scanning' | 'manual'>('starting');
  const [manual, setManual] = useState('');
  // Rappel gardé en référence : la boucle de lecture ne redémarre pas à chaque rendu
  const cb = useRef(onCode);
  cb.current = onCode;

  useEffect(() => {
    if (!open) return;
    setManual('');
    const Ctor = detectorCtor();
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) { setState('manual'); return; }
    let stream: MediaStream | null = null;
    let stop = false;
    setState('starting');
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stop || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        setState('scanning');
        const det = new Ctor({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code'] });
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          if (found[0]?.rawValue) { cb.current(found[0].rawValue.trim()); return; }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        if (!stop) { setState('manual'); toast.info('Caméra indisponible : saisissez le code'); }
      }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [open]);

  return (
    <Sheet open={open} onClose={onClose} title="Scanner un code-barres" subtitle={state === 'manual' ? 'Saisissez le code inscrit sous les barres' : 'Placez le code dans le cadre'}>
      <div className="flex flex-col gap-3 pb-2">
        {state !== 'manual' && (
          <div className="relative aspect-square overflow-hidden rounded-2xl bg-black">
            <video ref={video} muted playsInline className="h-full w-full object-cover" />
            <div className="pointer-events-none absolute inset-[18%] rounded-xl border-2 border-white/80" />
            {state === 'starting' && <Loader2 className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 animate-spin text-white" />}
          </div>
        )}
        <div className="flex gap-2">
          <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Code saisi à la main" className={inputCls} />
          <button type="button" disabled={!manual.trim()} onClick={() => onCode(manual.trim())} className="rounded-xl bg-[#0B57D0] px-4 font-semibold text-white disabled:opacity-50">OK</button>
        </div>
      </div>
    </Sheet>
  );
}

/** Quantité comptée : − [saisie] +. Vide = pas encore compté (si `nullable`). */
export function CountInput({ value, onChange, nullable }: { value: number | null; onChange: (n: number | null) => void; nullable?: boolean }) {
  const btn = 'flex h-11 w-11 items-center justify-center text-[22px] font-semibold disabled:opacity-40';
  return (
    <div className="flex shrink-0 items-center overflow-hidden rounded-xl border border-[#D0D5DD] bg-white">
      <button type="button" aria-label="Moins" className={btn} disabled={!value} onClick={() => onChange(Math.max(0, (value ?? 0) - 1))}>−</button>
      <input value={value ?? ''} inputMode="numeric" placeholder={nullable ? '—' : '0'} aria-label="Quantité"
        onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 6); onChange(d === '' ? (nullable ? null : 0) : Number(d)); }}
        onFocus={(e) => e.target.select()}
        className="h-11 w-14 border-x border-[#E4E7EC] text-center text-[17px] font-bold outline-none" />
      <button type="button" aria-label="Plus" className={btn} onClick={() => onChange((value ?? 0) + 1)}>+</button>
    </div>
  );
}
