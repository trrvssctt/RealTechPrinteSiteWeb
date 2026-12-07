import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { errMsg } from '@/lib/immo';
import { CONTRACT_TYPES, rhSend, todayDakar, type Allowance, type Contract, type ContractType } from '@/lib/rh';
import { Field, NativeSelect } from './RhUi';

export type ContractMode = 'create' | 'edit' | 'renew';

const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/**
 * Contrat de travail : création, avenant (motif obligatoire, tracé dans
 * l'historique) ou renouvellement (un nouveau contrat prend la suite).
 */
export default function ContractDialog({ open, onOpenChange, mode, employeeId, contract, defaultPosition, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; mode: ContractMode; employeeId: string; contract?: Contract | null;
  defaultPosition?: string | null; onSaved: () => void;
}) {
  const [type, setType] = useState<ContractType>('CDI');
  const [position, setPosition] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [trial, setTrial] = useState('');
  const [hours, setHours] = useState('40');
  const [salary, setSalary] = useState('');
  const [allowances, setAllowances] = useState<Allowance[]>([]);
  const [location, setLocation] = useState('');
  const [clauses, setClauses] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const c = contract;
    setReason('');
    if (mode === 'create' || !c) {
      setType('CDI'); setPosition(defaultPosition || ''); setStart(todayDakar()); setEnd(''); setTrial(''); setHours('40'); setSalary('');
      setAllowances([]); setLocation(''); setClauses('');
      return;
    }
    setType(c.contract_type); setPosition(c.position || ''); setHours(String(Number(c.weekly_hours))); setSalary(String(Number(c.base_salary)));
    setAllowances((c.allowances || []).map((a) => ({ ...a }))); setLocation(c.work_location || ''); setClauses(c.clauses || '');
    if (mode === 'renew') {
      const s = c.end_date ? addDays(c.end_date, 1) : todayDakar();
      setStart(s); setEnd(''); setTrial('');
    } else {
      setStart(c.start_date); setEnd(c.end_date || ''); setTrial(c.trial_end || '');
    }
  }, [open, mode, contract, defaultPosition]);

  const save = async () => {
    setBusy(true);
    const body = {
      contract_type: type, position: position || null, start_date: start, end_date: type === 'CDI' ? null : end || null,
      trial_end: trial || null, weekly_hours: Number(hours) || 40, base_salary: Number(salary) || 0,
      allowances: allowances.filter((a) => a.label.trim() && Number(a.amount) > 0), work_location: location || null, clauses: clauses || null,
      reason,
    };
    try {
      if (mode === 'create') await rhSend('POST', `/employees/${employeeId}/contracts`, body);
      else if (mode === 'edit') await rhSend('PATCH', `/contracts/${contract!.id}`, body);
      else await rhSend('POST', `/contracts/${contract!.id}/renew`, body);
      toast.success(mode === 'create' ? 'Contrat créé' : mode === 'edit' ? 'Avenant enregistré' : 'Contrat renouvelé');
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const needsReason = mode !== 'create';
  const valid = start && Number(salary) >= 0 && salary !== '' && (type === 'CDI' || end) && (!needsReason || reason.trim().length >= 10);
  const title = mode === 'create' ? 'Nouveau contrat' : mode === 'edit' ? `Modifier le contrat ${contract?.reference}` : `Renouveler le contrat ${contract?.reference}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {mode === 'edit' && 'Chaque modification est un avenant : le motif et les changements sont gardés dans l\'historique du contrat.'}
            {mode === 'renew' && 'L\'ancien contrat est clos, un nouveau contrat prend la suite. Un CDD ne peut pas dépasser 2 ans au total.'}
            {mode === 'create' && 'Le salaire de base et les indemnités servent au calcul de la paie.'}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type de contrat">
            <NativeSelect value={type} onChange={(e) => setType(e.target.value as ContractType)}>
              {Object.entries(CONTRACT_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Poste"><Input value={position} onChange={(e) => setPosition(e.target.value)} /></Field>
          <Field label="Début *"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label={type === 'CDI' ? 'Fin (sans objet pour un CDI)' : 'Fin *'}>
            <Input type="date" value={type === 'CDI' ? '' : end} disabled={type === 'CDI'} onChange={(e) => setEnd(e.target.value)} />
          </Field>
          {mode !== 'renew' && <Field label="Fin de la période d'essai"><Input type="date" value={trial} onChange={(e) => setTrial(e.target.value)} /></Field>}
          <Field label="Heures par semaine"><Input type="number" min="1" max="60" value={hours} onChange={(e) => setHours(e.target.value)} /></Field>
          <Field label="Salaire mensuel de base (FCFA) *"><Input type="number" min="0" step="1000" value={salary} onChange={(e) => setSalary(e.target.value)} /></Field>
          <Field label="Lieu de travail"><Input value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900">Indemnités mensuelles fixes</h3>
            <Button type="button" size="sm" variant="outline" onClick={() => setAllowances((a) => [...a, { label: '', amount: 0, taxable: false }])}>
              <Plus className="mr-1 h-4 w-4" />Ajouter
            </Button>
          </div>
          {allowances.length === 0 && <p className="text-xs text-gray-500">Transport, logement, panier… (facultatif)</p>}
          {allowances.map((a, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input className="min-w-[160px] flex-1" placeholder="Indemnité de transport" value={a.label}
                onChange={(e) => setAllowances((x) => x.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} />
              <Input className="w-32" type="number" min="0" placeholder="Montant" value={a.amount || ''}
                onChange={(e) => setAllowances((x) => x.map((y, j) => (j === i ? { ...y, amount: Number(e.target.value) } : y)))} />
              <label className="flex items-center gap-1.5 text-xs text-gray-600">
                <Checkbox checked={a.taxable} onCheckedChange={(v) => setAllowances((x) => x.map((y, j) => (j === i ? { ...y, taxable: !!v } : y)))} />
                imposable
              </label>
              <Button type="button" size="icon" variant="ghost" onClick={() => setAllowances((x) => x.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
        </div>

        <Field label="Clauses particulières"><Textarea rows={2} value={clauses} onChange={(e) => setClauses(e.target.value)} /></Field>
        {needsReason && (
          <Field label={mode === 'edit' ? "Motif de l'avenant *" : 'Motif du renouvellement *'} hint="10 caractères au moins">
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={mode === 'edit' ? 'Augmentation après évaluation annuelle…' : 'Renouvellement pour 6 mois…'} />
          </Field>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={save} disabled={busy || !valid}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {mode === 'create' ? 'Créer le contrat' : mode === 'edit' ? "Enregistrer l'avenant" : 'Renouveler'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
