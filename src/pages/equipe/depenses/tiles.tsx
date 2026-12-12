// Pictogrammes et couleurs des catégories de dépense (application des employés et du patron)
import type { ComponentType } from 'react';
import { Banknote, Box, Droplet, MoreVertical, Truck, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ExpenseTile } from '@/lib/equipe';

export const TILE_LOOK: Record<ExpenseTile, { icon: ComponentType<{ className?: string }>; tone: string; bar: string }> = {
  transport: { icon: Truck, tone: 'bg-[#EAF1FE] text-[#0B57D0]', bar: 'bg-[#0B57D0]' },
  carburant: { icon: Droplet, tone: 'bg-[#FEF0E6] text-[#C2410C]', bar: 'bg-[#C2410C]' },
  fournitures: { icon: Box, tone: 'bg-[#CCFBEF] text-[#0F766E]', bar: 'bg-[#0F766E]' },
  repas: { icon: Banknote, tone: 'bg-[#DCFCE7] text-[#15803D]', bar: 'bg-[#B42318]' },
  electricite: { icon: Zap, tone: 'bg-[#EDE9FE] text-[#6D28D9]', bar: 'bg-[#6D28D9]' },
  autre: { icon: MoreVertical, tone: 'bg-[#F2F4F7] text-[#5B6472]', bar: 'bg-[#98A2B3]' },
};

export function TileIcon({ tile, className }: { tile: ExpenseTile; className?: string }) {
  const L = TILE_LOOK[tile] || TILE_LOOK.autre;
  return <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', L.tone, className)}><L.icon className="h-6 w-6" /></span>;
}

const STATUS = {
  en_attente: { label: 'En attente', cls: 'bg-[#FEF0C7] text-[#B54708]' },
  valide: { label: 'Validée', cls: 'bg-[#DCFCE7] text-[#15803D]' },
  rejete: { label: 'Refusée', cls: 'bg-[#FEE4E2] text-[#B42318]' },
  annule: { label: 'Annulée', cls: 'bg-[#F2F4F7] text-[#5B6472]' },
} as const;
export function ExpenseStatus({ statut }: { statut: keyof typeof STATUS }) {
  const s = STATUS[statut] || STATUS.en_attente;
  return <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', s.cls)}><span className="h-1.5 w-1.5 rounded-full bg-current" />{s.label}</span>;
}
