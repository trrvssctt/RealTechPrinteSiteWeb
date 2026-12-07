import { Link, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { toneClass, type Tone } from '@/lib/immo';
import logoAlbouraq from '../../../assets/logo_albouraq.png';

export function Pill({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', toneClass(tone), className)}>
      {children}
    </span>
  );
}

export function StatusPill({ map, value }: { map: Record<string, [string, Tone]>; value: string | null | undefined }) {
  const [label, tone] = (value && map[value]) || [value || '—', 'gray' as Tone];
  return <Pill tone={tone}>{label}</Pill>;
}

const TABS = [
  { to: '/admin/immobilier', label: 'Tableau immobilier', exact: true },
  { to: '/admin/immobilier/biens', label: 'Biens et lots' },
  { to: '/admin/immobilier/locataires', label: 'Locataires' },
  { to: '/admin/immobilier/baux', label: 'Baux' },
  { to: '/admin/immobilier/factures', label: 'Factures et reçus' },
  { to: '/admin/immobilier/impayes', label: 'Impayés et relances' },
  { to: '/admin/immobilier/charges', label: 'Eau et électricité' },
  { to: '/admin/immobilier/parametres', label: 'Paramètres' },
];

// En-tête commun du module : logo Al Bouraq, titre, sous-titre, actions et onglets
export function ImmoHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <div className="space-y-4 mb-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="flex items-center gap-3">
          <img src={logoAlbouraq} alt="Al Bouraq Construction" className="h-12 w-auto rounded-md border bg-[#f6f1e7]" />
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
            {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <nav className="flex gap-1 overflow-x-auto rounded-xl border bg-white p-1">
        {TABS.map((t) => {
          const active = t.exact ? pathname === t.to : pathname === t.to || pathname.startsWith(`${t.to}/`);
          return (
            <Link
              key={t.to}
              to={t.to}
              className={cn(
                'whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium no-underline transition-colors',
                active ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900',
              )}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export function Kpi({ label, value, sub, tone = 'ink', icon }: {
  label: string; value: ReactNode; sub?: ReactNode; tone?: 'ink' | 'green' | 'red' | 'orange' | 'violet' | 'blue'; icon?: ReactNode;
}) {
  const color = { ink: 'text-gray-900', green: 'text-emerald-700', red: 'text-red-600', orange: 'text-orange-700', violet: 'text-violet-700', blue: 'text-blue-700' }[tone];
  const bg = { ink: 'bg-gray-100 text-gray-600', green: 'bg-emerald-50 text-emerald-600', red: 'bg-red-50 text-red-600', orange: 'bg-orange-50 text-orange-600', violet: 'bg-violet-50 text-violet-600', blue: 'bg-blue-50 text-blue-600' }[tone];
  return (
    <div className="rounded-xl border bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm text-gray-500">{label}</p>
          <p className={cn('mt-1 text-2xl font-bold tabular-nums', color)}>{value}</p>
          {sub && <p className="mt-1 text-xs text-gray-500">{sub}</p>}
        </div>
        {icon && <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', bg)}>{icon}</div>}
      </div>
    </div>
  );
}

export function Avatar({ name, className }: { name?: string | null; className?: string }) {
  const ini = (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  return (
    <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-500 to-yellow-700 text-xs font-semibold text-white', className)}>
      {ini}
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed bg-white p-10 text-center">
      <p className="font-semibold text-gray-800">{title}</p>
      {text && <p className="mt-1 text-sm text-gray-500">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
