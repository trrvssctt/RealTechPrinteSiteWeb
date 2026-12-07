import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { errMsg } from '@/lib/immo';
import { PAY_METHODS, rhGet, rhSend, todayDakar, type Company, type Department, type Employee } from '@/lib/rh';
import { Field, NativeSelect } from './RhUi';

type Form = Record<string, string | boolean>;
const EMPTY: Form = {
  company: 'realtech', first_name: '', last_name: '', phone: '', email: '', gender: '', birth_date: '', address: '', id_number: '',
  department_id: '', position: '', is_cadre: false, family_parts: '1', hire_date: '', pay_method: 'WAVE', pay_account: '',
  emergency_name: '', emergency_phone: '', notes: '', leave_opening_balance: '0',
};

// Création ou modification d'une fiche employé
export default function EmployeeDialog({ open, onOpenChange, employee, defaultCompany, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; employee?: Employee | null; defaultCompany?: Company | ''; onSaved: (e: Employee) => void;
}) {
  const [f, setF] = useState<Form>(EMPTY);
  const [depts, setDepts] = useState<Department[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    rhGet<Department[]>('/departments').then(setDepts).catch(() => setDepts([]));
    if (employee) {
      const next: Form = { ...EMPTY };
      for (const k of Object.keys(EMPTY)) {
        const v = (employee as unknown as Record<string, unknown>)[k];
        next[k] = typeof EMPTY[k] === 'boolean' ? !!v : v == null ? '' : String(v).slice(0, k.endsWith('_date') ? 10 : undefined);
      }
      setF(next);
    } else {
      setF({ ...EMPTY, company: defaultCompany || 'realtech', hire_date: todayDakar() });
    }
  }, [open, employee, defaultCompany]);

  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const save = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(f)) body[k] = v === '' ? null : v;
      body.family_parts = Number(f.family_parts) || 1;
      body.leave_opening_balance = Number(f.leave_opening_balance) || 0;
      const e = employee
        ? await rhSend<Employee>('PATCH', `/employees/${employee.id}`, body)
        : await rhSend<Employee>('POST', '/employees', body);
      toast.success(employee ? 'Fiche mise à jour' : `Employé créé : ${e.matricule}`);
      onOpenChange(false);
      onSaved(e);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const companyDepts = depts.filter((d) => d.company === f.company);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{employee ? `Modifier ${employee.first_name} ${employee.last_name}` : 'Nouvel employé'}</DialogTitle>
          <DialogDescription>Le numéro WhatsApp sert à recevoir les bulletins et à se connecter à l'espace employé.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Société">
            <NativeSelect value={String(f.company)} onChange={set('company')} disabled={!!employee}>
              <option value="realtech">RealTech Print</option>
              <option value="albouraq">Al Bouraq Construction</option>
            </NativeSelect>
          </Field>
          <Field label="Date d'entrée"><Input type="date" value={String(f.hire_date)} onChange={set('hire_date')} /></Field>
          <Field label="Prénom *"><Input value={String(f.first_name)} onChange={set('first_name')} /></Field>
          <Field label="Nom *"><Input value={String(f.last_name)} onChange={set('last_name')} /></Field>
          <Field label="Téléphone WhatsApp *" hint="Ex. 77 123 45 67"><Input inputMode="tel" value={String(f.phone)} onChange={set('phone')} /></Field>
          <Field label="E-mail"><Input type="email" value={String(f.email)} onChange={set('email')} /></Field>
          <Field label="Poste"><Input value={String(f.position)} onChange={set('position')} placeholder="Infographe, chauffeur…" /></Field>
          <Field label="Service">
            <NativeSelect value={String(f.department_id)} onChange={set('department_id')}>
              <option value="">—</option>
              {companyDepts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Sexe">
            <NativeSelect value={String(f.gender)} onChange={set('gender')}>
              <option value="">—</option><option value="F">Femme</option><option value="M">Homme</option>
            </NativeSelect>
          </Field>
          <Field label="Date de naissance"><Input type="date" value={String(f.birth_date)} onChange={set('birth_date')} /></Field>
          <Field label="N° pièce d'identité (CNI)"><Input value={String(f.id_number)} onChange={set('id_number')} /></Field>
          <Field label="Adresse"><Input value={String(f.address)} onChange={set('address')} /></Field>
        </div>

        <h3 className="mt-2 text-sm font-semibold text-gray-900">Paie</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Mode de paiement">
            <NativeSelect value={String(f.pay_method)} onChange={set('pay_method')}>
              {Object.entries(PAY_METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </NativeSelect>
          </Field>
          <Field label="N° Wave / Orange Money ou RIB"><Input value={String(f.pay_account)} onChange={set('pay_account')} /></Field>
          <Field label="Parts fiscales (IR)" hint="1 = célibataire sans enfant ; +0,5 par enfant ou conjoint">
            <Input type="number" step="0.5" min="1" max="5" value={String(f.family_parts)} onChange={set('family_parts')} />
          </Field>
          <Field label="Reprise du solde de congés (jours)" hint="Jours déjà acquis avant l'utilisation de l'outil">
            <Input type="number" step="0.5" value={String(f.leave_opening_balance)} onChange={set('leave_opening_balance')} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2">
            <Checkbox checked={!!f.is_cadre} onCheckedChange={(v) => setF((x) => ({ ...x, is_cadre: !!v }))} />
            Cadre (cotise aussi au régime complémentaire IPRES cadres)
          </label>
        </div>

        <h3 className="mt-2 text-sm font-semibold text-gray-900">Personne à prévenir</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nom"><Input value={String(f.emergency_name)} onChange={set('emergency_name')} /></Field>
          <Field label="Téléphone"><Input inputMode="tel" value={String(f.emergency_phone)} onChange={set('emergency_phone')} /></Field>
          <Field label="Notes internes" className="sm:col-span-2"><Textarea rows={2} value={String(f.notes)} onChange={set('notes')} /></Field>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={save} disabled={busy || !String(f.first_name).trim() || !String(f.last_name).trim() || String(f.phone).replace(/\D/g, '').length < 9}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{employee ? 'Enregistrer' : "Créer l'employé"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
