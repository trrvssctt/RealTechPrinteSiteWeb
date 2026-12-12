// Briques communes de la supervision des employés (maquettes S1 à S12)
import type { ComponentType, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, Camera, ClipboardList, Clock, Image as ImageIcon, Loader2, Receipt, ShoppingCart, Truck, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dayLabel, hm, type FeedIcon, type FeedItem, type Presence, type Range } from '@/lib/supervision';

export const Spinner = () => <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
export const F = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} F`;

const AVATAR = ['bg-[#FCE7F3] text-[#9D174D]', 'bg-[#CCFBEF] text-[#0F766E]', 'bg-[#EDE9FE] text-[#6D28D9]', 'bg-[#DCFCE7] text-[#15803D]', 'bg-[#EAF1FE] text-[#0B57D0]', 'bg-[#FEF0C7] text-[#B54708]'];
export function Avatar({ name, className }: { name: string; className?: string }) {
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  const tone = AVATAR[[...name].reduce((t, c) => t + c.charCodeAt(0), 0) % AVATAR.length];
  return <div className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[15px] font-bold', tone, className)}>{ini}</div>;
}

const PRESENCE: Record<Presence['state'], { cls: string; label: (p: Presence) => string }> = {
  present: { cls: 'bg-[#DCFCE7] text-[#15803D]', label: (p) => `Arrivée ${hm(p.clock_in)}` },
  late: { cls: 'bg-[#FEF0C7] text-[#B54708]', label: (p) => `En retard ${hm(p.clock_in)}` },
  absent: { cls: 'bg-[#FEE4E2] text-[#B42318]', label: () => 'Absent' },
  excused: { cls: 'bg-[#F2F4F7] text-[#344054]', label: () => 'Absence justifiée' },
  leave: { cls: 'bg-[#F2F4F7] text-[#344054]', label: () => 'En congé' },
  off: { cls: 'bg-[#F2F4F7] text-[#5B6472]', label: () => 'Repos' },
  not_yet: { cls: 'bg-[#F2F4F7] text-[#5B6472]', label: () => 'Pas encore arrivé' },
};
export function PresencePill({ p }: { p: Presence }) {
  const L = PRESENCE[p.state] || PRESENCE.not_yet;
  return <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', L.cls)}><span className="h-1.5 w-1.5 rounded-full bg-current" />{L.label(p)}</span>;
}

export function Chips<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]">
      {options.map(([id, label]) => (
        <button key={id} onClick={() => onChange(id)}
          className={cn('shrink-0 rounded-full border px-4 py-2 text-sm font-semibold', value === id ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#E4E7EC] bg-white text-[#344054]')}>{label}</button>
      ))}
    </div>
  );
}
export const RANGES: [Range, string][] = [['day', "Aujourd'hui"], ['week', 'Semaine'], ['month', 'Mois']];

const STAT_TONE = {
  green: 'bg-[#DCFCE7] text-[#15803D]', blue: 'bg-[#EAF1FE] text-[#0B57D0]', orange: 'bg-[#FEF0E6] text-[#C2410C]',
  violet: 'bg-[#EDE9FE] text-[#6D28D9]', teal: 'bg-[#CCFBEF] text-[#0F766E]', gray: 'bg-[#F2F4F7] text-[#344054]', red: 'bg-[#FEE4E2] text-[#B42318]',
};
export function Stat({ value, label, tone }: { value: ReactNode; label: string; tone: keyof typeof STAT_TONE }) {
  return (
    <div className={cn('min-w-0 rounded-xl px-3 py-2.5', STAT_TONE[tone])}>
      <p className="m-0 truncate text-[17px] font-bold leading-tight">{value}</p>
      <p className="m-0 truncate text-xs opacity-90">{label}</p>
    </div>
  );
}

const ICON: Record<FeedIcon, { icon: ComponentType<{ className?: string }>; cls: string }> = {
  sale: { icon: ShoppingCart, cls: 'bg-[#EAF1FE] text-[#0B57D0]' },
  cash: { icon: Banknote, cls: 'bg-[#DCFCE7] text-[#15803D]' },
  delivery: { icon: Truck, cls: 'bg-[#EAF1FE] text-[#0B57D0]' },
  expense: { icon: Receipt, cls: 'bg-[#FEF0E6] text-[#C2410C]' },
  clock: { icon: Clock, cls: 'bg-[#DCFCE7] text-[#15803D]' },
  late: { icon: Clock, cls: 'bg-[#FEF0E6] text-[#C2410C]' },
  product: { icon: Camera, cls: 'bg-[#EDE9FE] text-[#6D28D9]' },
  inventory: { icon: ClipboardList, cls: 'bg-[#CCFBEF] text-[#0F766E]' },
  cancel: { icon: X, cls: 'bg-[#FEE4E2] text-[#B42318]' },
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Fil d'activité : heure, pictogramme, ce qui s'est passé, pièce jointe. `withWho` : préfixe « Cheikh · ». */
export function Feed({ items, withWho, groupByDay }: { items: FeedItem[]; withWho?: boolean; groupByDay?: boolean }) {
  let lastDay = '';
  return (
    <div className="flex flex-col">
      {items.map((it, i) => {
        const L = ICON[it.icon] || ICON.sale;
        const day = dayLabel(it.at);
        const header = groupByDay && day !== lastDay ? day : null;
        lastDay = day;
        const title = withWho && it.who ? `${it.who} · ${it.title}` : cap(it.title);
        const row = (
          <div className={cn('flex gap-3 py-3.5', i > 0 && !header && 'border-t border-[#F2F4F7]')}>
            <span className="w-11 shrink-0 pt-0.5 text-sm font-semibold text-[#5B6472]">{hm(it.at)}</span>
            <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', L.cls)}><L.icon className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[15px] font-bold leading-snug">{title}</p>
              {it.body && <p className="m-0 text-sm text-[#5B6472]">{it.body}</p>}
              {it.attachment && (
                <span className={cn('mt-0.5 inline-flex items-center gap-1 text-sm font-semibold', it.attachment.warn ? 'text-[#B42318]' : 'text-[#0B57D0]')}>
                  {it.attachment.warn ? <Receipt className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}{it.attachment.label}
                </span>
              )}
            </div>
          </div>
        );
        return (
          <div key={it.id}>
            {header && <p className={cn('m-0 border-b border-[#E4E7EC] pb-2 text-[15px] font-bold', i > 0 && 'mt-4')}>{header}</p>}
            {it.link ? <Link to={it.link} className="block text-[#101828] no-underline">{row}</Link> : row}
          </div>
        );
      })}
    </div>
  );
}
