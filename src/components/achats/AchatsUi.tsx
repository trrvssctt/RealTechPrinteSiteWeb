import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';

// En-tête des pages Achats : pastille icône, titre, sous-titre, actions
export function PageHeader({ icon, title, subtitle, actions, back, badges }: {
  icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode;
  back?: { to: string; label: string }; badges?: ReactNode;
}) {
  return (
    <div className="mb-6 space-y-3">
      {back && (
        <Link to={back.to} className="inline-flex items-center gap-1 text-sm font-medium text-blue-700 no-underline hover:underline">
          <ChevronLeft className="h-4 w-4" />{back.label}
        </Link>
      )}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          {icon && <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">{icon}</div>}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
              {badges}
            </div>
            {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Bar({ value, tone = 'blue' }: { value: number; tone?: 'blue' | 'green' | 'violet' }) {
  const color = value >= 100 ? 'bg-emerald-600' : { blue: 'bg-blue-600', green: 'bg-emerald-600', violet: 'bg-violet-600' }[tone];
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-200">
        <div className={cn('h-full rounded-full', color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
      <span className="w-10 text-right text-xs tabular-nums text-gray-500">{value} %</span>
    </div>
  );
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn('space-y-1', className)}>
      <Label className="text-xs text-gray-600">{label}</Label>
      {children}
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

// Choix en segments (Type, Société, Devise…)
export function Segmented<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string }[];
}) {
  return (
    <div className="flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn('flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
            value === o.value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border bg-white p-5 shadow-sm', className)}>
      {(title || right) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-semibold text-gray-900">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Notice({ tone = 'blue', title, children, icon }: { tone?: 'blue' | 'orange' | 'red'; title?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  const c = { blue: 'border-blue-200 bg-blue-50 text-blue-800', orange: 'border-orange-200 bg-orange-50 text-orange-800', red: 'border-red-200 bg-red-50 text-red-800' }[tone];
  return (
    <div className={cn('flex gap-3 rounded-lg border p-3 text-sm', c)}>
      {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
      <div>
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="opacity-90">{children}</div>}
      </div>
    </div>
  );
}
