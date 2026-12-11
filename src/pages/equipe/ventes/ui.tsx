// Briques communes des écrans de vente (maquettes E5 à E15)
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, Building2, Check, FileSignature, Smartphone, X } from 'lucide-react';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { cn } from '@/lib/utils';
import { F, PAY_METHODS, due, orderRef, orderState, paidPct, payName, type OrderCard, type OrderTone, type PayMethodId } from '@/lib/equipe';
import { avatarTone } from '../EquipeLayout';

const PILL: Record<OrderTone, string> = {
  blue: 'bg-[#EAF1FE] text-[#0B57D0]',
  orange: 'bg-[#FEF0E6] text-[#C2410C]',
  green: 'bg-[#DCFCE7] text-[#15803D]',
  gray: 'bg-[#F2F4F7] text-[#5B6472]',
  violet: 'bg-[#EDE9FE] text-[#6D28D9]',
};
export function Pill({ tone, children, dot = true }: { tone: OrderTone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', PILL[tone])}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}{children}
    </span>
  );
}

/** Barre « payé x % » : verte une fois soldée, orange sinon. */
export function PayBar({ total, paid, className }: { total: number; paid: number; className?: string }) {
  const pct = paidPct({ total, paid });
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E4E7EC]">
        <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-[#15803D]' : 'bg-[#C2410C]')} style={{ width: `${pct}%` }} />
      </div>
      <span className="shrink-0 text-xs text-[#5B6472]">payé {pct} %</span>
    </div>
  );
}

export const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
export function ClientAvatar({ name, className }: { name: string; className?: string }) {
  return <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold', avatarTone(name), className)}>{initialsOf(name)}</div>;
}

export const placedLabel = (iso: string) => {
  const d = new Date(iso);
  const day = (x: Date) => x.toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' });
  const now = new Date();
  const yest = new Date(now.getTime() - 864e5);
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' });
  if (day(d) === day(now)) return `aujourd'hui ${time}`;
  if (day(d) === day(yest)) return `hier ${time}`;
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Africa/Dakar' }).replace('.', '');
};

/** Carte d'une vente (liste E5, fiche client E15). */
export function OrderCardView({ o, showClient = true }: { o: OrderCard; showClient?: boolean }) {
  const st = orderState(o);
  const rest = due(o);
  return (
    <Link to={`/equipe/ventes/commande/${o.id}`} className="block rounded-2xl border border-[#E4E7EC] bg-white p-4 text-[#101828] no-underline shadow-[0_1px_2px_rgba(16,24,40,0.05)] active:bg-[#F9FAFB]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 truncate text-[17px] font-bold">{showClient ? o.client_name : orderRef(o.id)}</p>
          <p className="m-0 text-[13px] text-[#5B6472]">
            {showClient ? `${orderRef(o.id)} · ${placedLabel(o.placed_at)}` : `${placedLabel(o.placed_at)} · ${o.n_items} article${o.n_items > 1 ? 's' : ''}`}
          </p>
        </div>
        <p className={cn('m-0 shrink-0 text-[17px] font-bold', o.status === 'cancelled' && 'text-[#98A2B3] line-through')}>{F(o.total)}</p>
      </div>
      {o.status !== 'cancelled' && <PayBar total={o.total} paid={o.paid} className="mt-3" />}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span className="text-[13px] text-[#5B6472]">{o.status === 'cancelled' ? 'Vente annulée' : rest > 0 ? `Reste ${F(rest)}` : payName(o.last_method) || 'Payé'}</span>
        <Pill tone={st.tone}>{st.label}</Pill>
      </div>
    </Link>
  );
}

/** Onglets segmentés (Commandes · Factures · Clients, Vente directe · Commande…). */
export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[]; className?: string }) {
  return (
    <div className={cn('flex rounded-2xl bg-[#E9EDF3] p-1', className)}>
      {options.map((o) => (
        <button key={o.id} type="button" onClick={() => onChange(o.id)}
          className={cn('flex-1 rounded-xl px-2 py-2.5 text-[15px] font-medium transition', value === o.id ? 'bg-white font-semibold text-[#101828] shadow-sm' : 'text-[#5B6472]')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const PAY_ICON: Record<PayMethodId, { icon: typeof Banknote; tone: string }> = {
  cash: { icon: Banknote, tone: 'bg-[#DCFCE7] text-[#15803D]' },
  wave: { icon: Smartphone, tone: 'bg-[#E0F2FE] text-[#0369A1]' },
  orange_money: { icon: Smartphone, tone: 'bg-[#FFEDD5] text-[#C2410C]' },
  transfer: { icon: Building2, tone: 'bg-[#EAF1FE] text-[#0B57D0]' },
  cheque: { icon: FileSignature, tone: 'bg-[#EDE9FE] text-[#6D28D9]' },
};
/** Modes de paiement en grosses tuiles. */
export function PayMethodGrid({ value, onChange, only }: { value: PayMethodId; onChange: (m: PayMethodId) => void; only?: PayMethodId[] }) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {PAY_METHODS.filter((m) => !only || only.includes(m.id)).map((m) => {
        const I = PAY_ICON[m.id];
        const on = value === m.id;
        return (
          <button key={m.id} type="button" onClick={() => onChange(m.id)}
            className={cn('relative flex flex-col items-start gap-3 rounded-2xl border bg-white p-3.5 text-left', on ? 'border-2 border-[#0B57D0] bg-[#F5F8FF]' : 'border-[#E4E7EC]')}>
            <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', I.tone)}><I.icon className="h-5 w-5" /></span>
            <span className="text-[16px] font-semibold">{m.label}</span>
            {on && <span className="absolute right-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#0B57D0] text-white"><Check className="h-4 w-4" /></span>}
          </button>
        );
      })}
    </div>
  );
}

/** Champ montant en grand (« 53 400 F CFA »). */
export function AmountInput({ value, onChange, max, autoFocus }: { value: number; onChange: (n: number) => void; max?: number; autoFocus?: boolean }) {
  return (
    <label className="flex items-center rounded-2xl border-2 border-[#0B57D0] bg-white px-4 py-3">
      <input inputMode="numeric" autoFocus={autoFocus} aria-label="Montant reçu"
        value={value ? new Intl.NumberFormat('fr-FR').format(value).replace(/[\u202f\u00a0]/g, ' ') : ''}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, '')) || 0;
          onChange(max != null ? Math.min(n, max) : n);
        }}
        placeholder="0" className="min-w-0 flex-1 bg-transparent text-[30px] font-bold outline-none placeholder:text-[#98A2B3]" />
      <span className="text-sm text-[#5B6472]">F CFA</span>
    </label>
  );
}

/** Barre d'actions collée en bas de l'écran (au-dessus de la zone système). */
export function BottomBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E4E7EC] bg-white pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3">
      <div className={cn('mx-auto flex max-w-md gap-2.5 px-4', className)}>{children}</div>
    </div>
  );
}
export const btnPrimary = 'flex h-14 min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#0B57D0] px-4 text-[17px] font-semibold text-white disabled:opacity-50';
export const btnOutline = 'flex h-14 min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-[#0B57D0] bg-white px-4 text-[17px] font-semibold text-[#0B57D0] disabled:opacity-50';
export const btnGreen = 'flex h-14 min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#15803D] px-4 text-[17px] font-semibold text-white disabled:opacity-50';

/** Feuille du bas avec titre et croix. */
export function Sheet({ open, onClose, title, subtitle, children }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode }) {
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent className="max-h-[92vh]">
        <div className="mx-auto w-full max-w-md overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
          <div className="flex items-start justify-between gap-3 py-3">
            <div className="min-w-0">
              <DrawerTitle className="m-0 text-xl font-bold">{title}</DrawerTitle>
              {subtitle ? <DrawerDescription className="m-0 text-sm text-[#5B6472]">{subtitle}</DrawerDescription> : <DrawerDescription className="sr-only">{title}</DrawerDescription>}
            </div>
            <button aria-label="Fermer" onClick={onClose} className="p-1"><X className="h-6 w-6" /></button>
          </div>
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-sm text-[#5B6472]">{children}</p>;
}
