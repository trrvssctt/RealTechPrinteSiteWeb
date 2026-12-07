import { useEffect, useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { COMPANIES, type Company } from '@/lib/rh';
import { errMsg } from '@/lib/immo';

export { Pill, StatusPill, Kpi, Avatar, Empty } from '@/components/immo/ImmoUi';

const TABS = [
  { to: '/admin/rh', label: 'Tableau RH', exact: true },
  { to: '/admin/rh/employes', label: 'Employés' },
  { to: '/admin/rh/pointage', label: 'Pointage' },
  { to: '/admin/rh/validations', label: 'Validations' },
  { to: '/admin/rh/paie', label: 'Paie' },
  { to: '/admin/rh/avances', label: 'Avances et primes' },
  { to: '/admin/rh/parametres', label: 'Paramètres' },
];

// Société choisie (toutes, RealTech ou Al Bouraq), mémorisée entre les écrans
const KEY = 'rhCompany';
export function useCompany(): [Company | '', (c: Company | '') => void] {
  const [c, setC] = useState<Company | ''>(() => (localStorage.getItem(KEY) as Company | '') || '');
  useEffect(() => {
    if (c) localStorage.setItem(KEY, c); else localStorage.removeItem(KEY);
  }, [c]);
  return [c, setC];
}
export const companyQuery = (c: Company | '', first = true) => (c ? `${first ? '?' : '&'}company=${c}` : '');

export function CompanySwitch({ value, onChange, allowAll = true }: { value: Company | ''; onChange: (c: Company | '') => void; allowAll?: boolean }) {
  const opts: [Company | '', string][] = [...(allowAll ? [['', 'Toutes'] as [Company | '', string]] : []), ['realtech', 'RealTech'], ['albouraq', 'Al Bouraq']];
  return (
    <div className="inline-flex rounded-lg border bg-white p-0.5">
      {opts.map(([k, l]) => (
        <button
          key={k || 'all'}
          type="button"
          onClick={() => onChange(k)}
          className={cn('rounded-md px-3 py-1.5 text-sm font-medium', value === k ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50')}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function RhHeader({ title, subtitle, actions, badge }: { title: string; subtitle?: ReactNode; actions?: ReactNode; badge?: number }) {
  const { pathname } = useLocation();
  return (
    <div className="mb-6 space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
          {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <nav className="flex gap-1 overflow-x-auto rounded-xl border bg-white p-1">
        {TABS.map((t) => {
          const active = t.exact ? pathname === t.to : pathname === t.to || pathname.startsWith(`${t.to}/`);
          return (
            <Link
              key={t.to}
              to={t.to}
              className={cn(
                'relative whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium no-underline transition-colors',
                active ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900',
              )}
            >
              {t.label}
              {t.to === '/admin/rh/validations' && !!badge && (
                <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">{badge}</span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label className="text-sm text-gray-700">{label}</Label>
      {children}
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

export function NativeSelect({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...p}
      className={cn('flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50', className)}
    >
      {children}
    </select>
  );
}

export function CompanyTag({ company }: { company: Company }) {
  return (
    <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-semibold', company === 'albouraq' ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-blue-700')}>
      {company === 'albouraq' ? 'Al Bouraq' : 'RealTech'}
    </span>
  );
}
export const companyName = (c: Company) => COMPANIES[c];

/**
 * Fenêtre de confirmation avec motif (refus, résiliation, modification…).
 * `minLength` : motif obligatoire d'au moins N caractères (0 = facultatif).
 */
export function ReasonDialog({ open, onOpenChange, title, description, label = 'Motif', minLength = 3, confirm, tone = 'default', onConfirm, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: ReactNode; label?: string; minLength?: number;
  confirm: string; tone?: 'default' | 'destructive'; onConfirm: (reason: string) => Promise<void>; children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setReason(''); }, [open]);
  const ok = reason.trim().length >= minLength;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        <Field label={label} hint={minLength > 0 ? `${minLength} caractères au moins` : 'Facultatif'}>
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button
            variant={tone}
            disabled={busy || !ok}
            onClick={async () => {
              setBusy(true);
              try { await onConfirm(reason.trim()); onOpenChange(false); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
            }}
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
