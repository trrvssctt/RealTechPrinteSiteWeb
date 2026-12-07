import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { errMsg, fcfa } from '@/lib/immo';
import { LEAVE_KINDS, currentPeriod, rhSend, shiftPeriod, todayDakar } from '@/lib/rh';
import { Field, NativeSelect } from './RhUi';

export type EntryKind = 'leave' | 'advance' | 'bonus' | 'attendance';

function Shell({ open, onOpenChange, title, description, busy, valid, confirm, onSubmit, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; busy: boolean; valid: boolean;
  confirm: string; onSubmit: () => void; children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">{children}</div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={onSubmit} disabled={busy || !valid}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Saisies de l'administration pour un employé : congé (validé d'office),
 * avance ou prêt, prime du mois, correction de pointage.
 */
export default function EntryDialog({ kind, open, onOpenChange, employeeId, employeeName, baseSalary, initialDay, onSaved }: {
  kind: EntryKind; open: boolean; onOpenChange: (o: boolean) => void; employeeId: string; employeeName: string;
  baseSalary?: number; initialDay?: string; onSaved: () => void;
}) {
  const [v, setV] = useState<Record<string, string | boolean>>({});
  const [busy, setBusy] = useState(false);
  const today = todayDakar();

  useEffect(() => {
    if (!open) return;
    if (kind === 'leave') setV({ kind: 'ANNUEL', start_date: today, end_date: today, half_day: false, reason: '', approve: true, justify_type: 'ABSENCE' });
    if (kind === 'advance') setV({ kind: 'AVANCE', amount: '', months: '1', first_period: shiftPeriod(currentPeriod(), 1), reason: '' });
    if (kind === 'bonus') setV({ label: '', amount: '', period: currentPeriod(), taxable: true });
    if (kind === 'attendance') setV({ day: initialDay || today, clock_in: '', clock_out: '', note: '' });
  }, [open, kind, today, initialDay]);

  const set = (k: string) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const s = (k: string) => String(v[k] ?? '');

  const submit = async () => {
    setBusy(true);
    try {
      if (kind === 'leave') await rhSend('POST', `/employees/${employeeId}/leaves`, { ...v, end_date: v.kind === 'JUSTIFICATION' ? v.start_date : v.end_date });
      if (kind === 'advance') await rhSend('POST', `/employees/${employeeId}/advances`, { ...v, amount: Number(v.amount), months: Number(v.months) });
      if (kind === 'bonus') await rhSend('POST', `/employees/${employeeId}/bonuses`, { ...v, amount: Number(v.amount) });
      if (kind === 'attendance') await rhSend('PUT', `/employees/${employeeId}/attendance`, { day: v.day, clock_in: v.clock_in || null, clock_out: v.clock_out || null, note: v.note || null });
      toast.success('Enregistré');
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const common = { open, onOpenChange, busy, onSubmit: submit };

  if (kind === 'leave') {
    const just = v.kind === 'JUSTIFICATION';
    return (
      <Shell {...common} title={`Congé ou absence · ${employeeName}`} description="Saisi par l'administration : validé directement si la case est cochée."
        confirm="Enregistrer" valid={!!v.start_date && (v.kind === 'ANNUEL' || s('reason').trim().length > 0)}>
        <Field label="Type" className="sm:col-span-2">
          <NativeSelect value={s('kind')} onChange={set('kind')}>
            {Object.entries(LEAVE_KINDS).map(([k, l]) => <option key={k} value={k}>{k === 'JUSTIFICATION' ? "Justification d'absence ou de retard" : l}</option>)}
          </NativeSelect>
        </Field>
        {just && (
          <Field label="À justifier" className="sm:col-span-2">
            <NativeSelect value={s('justify_type')} onChange={set('justify_type')}><option value="ABSENCE">Une absence</option><option value="RETARD">Un retard</option></NativeSelect>
          </Field>
        )}
        <Field label={just ? 'Jour' : 'Du'}><Input type="date" value={s('start_date')} onChange={set('start_date')} /></Field>
        {!just && <Field label="Au"><Input type="date" value={s('end_date')} onChange={set('end_date')} /></Field>}
        <Field label="Motif" className="sm:col-span-2"><Textarea rows={2} value={s('reason')} onChange={set('reason')} /></Field>
        {!just && (
          <label className="flex items-center gap-2 text-sm text-gray-700"><Checkbox checked={!!v.half_day} onCheckedChange={(c) => setV((x) => ({ ...x, half_day: !!c }))} />Demi-journée</label>
        )}
        <label className="flex items-center gap-2 text-sm text-gray-700"><Checkbox checked={!!v.approve} onCheckedChange={(c) => setV((x) => ({ ...x, approve: !!c }))} />Valider directement</label>
      </Shell>
    );
  }

  if (kind === 'advance') {
    const monthly = Math.ceil((Number(v.amount) || 0) / Math.max(1, Number(v.months) || 1));
    return (
      <Shell {...common} title={`Avance ou prêt · ${employeeName}`} description="Accordé directement ; la retenue est faite sur les bulletins à partir du mois choisi."
        confirm="Accorder" valid={Number(v.amount) > 0 && s('reason').trim().length > 0}>
        <Field label="Type">
          <NativeSelect value={s('kind')} onChange={set('kind')}><option value="AVANCE">Avance sur salaire</option><option value="PRET">Prêt</option></NativeSelect>
        </Field>
        <Field label="Montant (FCFA)"><Input type="number" min="0" step="1000" value={s('amount')} onChange={set('amount')} /></Field>
        <Field label="Remboursé en (mois)"><Input type="number" min="1" max={v.kind === 'PRET' ? 24 : 12} value={s('months')} onChange={set('months')} /></Field>
        <Field label="Première retenue"><Input type="month" value={s('first_period')} onChange={set('first_period')} /></Field>
        <Field label="Motif" className="sm:col-span-2"><Textarea rows={2} value={s('reason')} onChange={set('reason')} /></Field>
        <p className="text-sm text-gray-600 sm:col-span-2">
          Retenue : <b>{fcfa(monthly)}</b> par mois
          {baseSalary ? <> · {Math.round((monthly / baseSalary) * 100)} % du salaire de base</> : null}
        </p>
      </Shell>
    );
  }

  if (kind === 'bonus') {
    return (
      <Shell {...common} title={`Prime · ${employeeName}`} description="Ajoutée au bulletin du mois choisi (tant que la paie de ce mois n'est pas validée)."
        confirm="Ajouter la prime" valid={Number(v.amount) > 0 && s('label').trim().length > 0}>
        <Field label="Libellé" className="sm:col-span-2"><Input value={s('label')} onChange={set('label')} placeholder="Prime de rendement, de fin d'année…" /></Field>
        <Field label="Montant (FCFA)"><Input type="number" min="0" step="1000" value={s('amount')} onChange={set('amount')} /></Field>
        <Field label="Mois de paie"><Input type="month" value={s('period')} onChange={set('period')} /></Field>
        <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2">
          <Checkbox checked={!!v.taxable} onCheckedChange={(c) => setV((x) => ({ ...x, taxable: !!c }))} />Soumise aux cotisations et à l'impôt
        </label>
      </Shell>
    );
  }

  return (
    <Shell {...common} title={`Pointage · ${employeeName}`} description="Saisie ou correction : laissez une heure vide pour ne pas la changer."
      confirm="Enregistrer" valid={!!v.day && !!(v.clock_in || v.clock_out)}>
      <Field label="Jour" className="sm:col-span-2"><Input type="date" max={today} value={s('day')} onChange={set('day')} /></Field>
      <Field label="Arrivée"><Input type="time" value={s('clock_in')} onChange={set('clock_in')} /></Field>
      <Field label="Départ"><Input type="time" value={s('clock_out')} onChange={set('clock_out')} /></Field>
      <Field label="Note" className="sm:col-span-2"><Input value={s('note')} onChange={set('note')} placeholder="Oubli de pointage, panne…" /></Field>
    </Shell>
  );
}
