import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { dateFr, errMsg } from '@/lib/immo';
import { COMPANIES, WEEKDAYS, rhGet, rhSend, type Company, type Department, type RhSettings } from '@/lib/rh';
import { Field, NativeSelect, RhHeader } from '@/components/rh/RhUi';

function Card({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border bg-white p-5 shadow-sm">
      <h2 className="font-semibold text-gray-900">{title}</h2>
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

export default function RhParametres() {
  const [s, setS] = useState<RhSettings | null>(null);
  const [depts, setDepts] = useState<Department[]>([]);
  const [newDept, setNewDept] = useState<{ company: Company; name: string }>({ company: 'realtech', name: '' });
  const [holiday, setHoliday] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDepts = () => rhGet<Department[]>('/departments').then(setDepts).catch(() => {});
  useEffect(() => {
    rhGet<RhSettings>('/settings').then(setS).catch((e) => toast.error(errMsg(e)));
    loadDepts();
  }, []);

  if (!s) return <div><RhHeader title="Paramètres RH" /><Skeleton className="h-96 rounded-xl" /></div>;

  const up = (patch: Partial<RhSettings>) => setS((x) => (x ? { ...x, ...patch } : x));
  const numIn = (value: number, onChange: (n: number) => void, step = '1') => (
    <Input type="number" step={step} value={Number.isFinite(value) ? value : ''} onChange={(e) => onChange(Number(e.target.value))} />
  );

  const save = async () => {
    setBusy(true);
    try {
      setS(await rhSend<RhSettings>('PUT', '/settings', s));
      toast.success('Paramètres enregistrés');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-20">
      <RhHeader
        title="Paramètres RH"
        subtitle="Horaires, règles de retard et d'absence, cotisations et identité des sociétés"
        actions={<Button onClick={save} disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Enregistrer</Button>}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Horaires de travail">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Début"><Input type="time" value={s.work_start} onChange={(e) => up({ work_start: e.target.value })} /></Field>
            <Field label="Fin"><Input type="time" value={s.work_end} onChange={(e) => up({ work_end: e.target.value })} /></Field>
            <Field label="Pause (minutes)">{numIn(s.break_minutes, (n) => up({ break_minutes: n }))}</Field>
            <Field label="Tolérance de retard (min)">{numIn(s.late_tolerance, (n) => up({ late_tolerance: n }))}</Field>
          </div>
          <p className="mb-2 mt-4 text-sm text-gray-700">Jours travaillés</p>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((w, i) => {
              const d = i + 1;
              const on = s.workdays.includes(d);
              return (
                <button key={w} type="button" onClick={() => up({ workdays: on ? s.workdays.filter((x) => x !== d) : [...s.workdays, d].sort() })}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${on ? 'border-blue-600 bg-blue-600 text-white' : 'bg-white text-gray-600'}`}>{w}</button>
              );
            })}
          </div>
        </Card>

        <Card title="Retards et absences" hint="Appliqué automatiquement au calcul de la paie, sauf justification validée">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Retard sanctionné au-delà de (min)">{numIn(s.rules.late_threshold, (n) => up({ rules: { ...s.rules, late_threshold: n } }))}</Field>
            <Field label="Heures retenues par retard">{numIn(s.rules.late_deduct_hours, (n) => up({ rules: { ...s.rules, late_deduct_hours: n } }), '0.5')}</Field>
            <Field label="Avertissement après (retards / mois)">{numIn(s.rules.late_warning_count, (n) => up({ rules: { ...s.rules, late_warning_count: n } }))}</Field>
            <Field label="Jours retenus par absence">{numIn(s.rules.absence_deduct_days, (n) => up({ rules: { ...s.rules, absence_deduct_days: n } }), '0.5')}</Field>
          </div>
        </Card>

        <Card title="Paie, congés et avances">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Jour de versement (mois suivant)">{numIn(s.pay_day, (n) => up({ pay_day: n }))}</Field>
            <Field label="Congés acquis par mois (jours)">{numIn(s.leave_days_per_month, (n) => up({ leave_days_per_month: n }), '0.5')}</Field>
            <Field label="Plafond d'une avance (% du salaire)">{numIn(s.advance_max_pct, (n) => up({ advance_max_pct: n }))}</Field>
          </div>
          <p className="mb-2 mt-4 text-sm text-gray-700">Majoration des heures supplémentaires (%)</p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="8 premières h / sem.">{numIn(s.overtime.first8, (n) => up({ overtime: { ...s.overtime, first8: n } }))}</Field>
            <Field label="Au-delà">{numIn(s.overtime.beyond8, (n) => up({ overtime: { ...s.overtime, beyond8: n } }))}</Field>
            <Field label="Nuit">{numIn(s.overtime.night, (n) => up({ overtime: { ...s.overtime, night: n } }))}</Field>
            <Field label="Dimanche / férié">{numIn(s.overtime.sunday, (n) => up({ overtime: { ...s.overtime, sunday: n } }))}</Field>
          </div>
        </Card>

        <Card title="Jours fériés" hint="Fixes chaque année (MM-JJ) et fêtes religieuses à dates variables (Tabaski, Korité, Maouloud…)">
          <p className="text-sm text-gray-700">Fixes : {s.fixed_holidays.join(', ')}</p>
          <div className="mt-3 flex gap-2">
            <Input type="date" value={holiday} onChange={(e) => setHoliday(e.target.value)} />
            <Button variant="outline" disabled={!holiday} onClick={() => { up({ holidays: [...new Set([...s.holidays, holiday])].sort() }); setHoliday(''); }}><Plus className="h-4 w-4" /></Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {s.holidays.map((h) => (
              <span key={h} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs">
                {dateFr(h)}<button type="button" onClick={() => up({ holidays: s.holidays.filter((x) => x !== h) })}><Trash2 className="h-3 w-3 text-red-600" /></button>
              </span>
            ))}
            {s.holidays.length === 0 && <span className="text-xs text-gray-500">Aucune fête variable saisie.</span>}
          </div>
        </Card>

        <Card title="Cotisations sociales (%)" hint="Valeurs par défaut du Sénégal : à faire confirmer par votre comptable">
          <div className="grid grid-cols-3 gap-3">
            <Field label="IPRES salarié">{numIn(s.social.ipres_rg_emp, (n) => up({ social: { ...s.social, ipres_rg_emp: n } }), '0.1')}</Field>
            <Field label="IPRES employeur">{numIn(s.social.ipres_rg_er, (n) => up({ social: { ...s.social, ipres_rg_er: n } }), '0.1')}</Field>
            <Field label="Plafond IPRES">{numIn(s.social.ipres_rg_cap, (n) => up({ social: { ...s.social, ipres_rg_cap: n } }))}</Field>
            <Field label="Cadre salarié">{numIn(s.social.ipres_rc_emp, (n) => up({ social: { ...s.social, ipres_rc_emp: n } }), '0.1')}</Field>
            <Field label="Cadre employeur">{numIn(s.social.ipres_rc_er, (n) => up({ social: { ...s.social, ipres_rc_er: n } }), '0.1')}</Field>
            <Field label="Plafond cadre">{numIn(s.social.ipres_rc_cap, (n) => up({ social: { ...s.social, ipres_rc_cap: n } }))}</Field>
            <Field label="CSS prest. familiales">{numIn(s.social.css_pf, (n) => up({ social: { ...s.social, css_pf: n } }), '0.1')}</Field>
            <Field label="CSS accidents">{numIn(s.social.css_at, (n) => up({ social: { ...s.social, css_at: n } }), '0.1')}</Field>
            <Field label="Plafond CSS">{numIn(s.social.css_cap, (n) => up({ social: { ...s.social, css_cap: n } }))}</Field>
            <Field label="CFCE employeur">{numIn(s.social.cfce, (n) => up({ social: { ...s.social, cfce: n } }), '0.1')}</Field>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <Field label="Impôt sur le revenu">
              <NativeSelect value={s.tax.mode} onChange={(e) => up({ tax: { ...s.tax, mode: e.target.value as 'bareme' | 'aucun' } })}>
                <option value="bareme">Barème</option><option value="aucun">Ne pas retenir</option>
              </NativeSelect>
            </Field>
            <Field label="Abattement (%)">{numIn(s.tax.abatement_pct, (n) => up({ tax: { ...s.tax, abatement_pct: n } }))}</Field>
            <Field label="Plafond abattement">{numIn(s.tax.abatement_cap, (n) => up({ tax: { ...s.tax, abatement_cap: n } }))}</Field>
          </div>
          <label className="mt-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <Checkbox checked={s.validated_by_accountant} onCheckedChange={(v) => up({ validated_by_accountant: !!v })} />
            Taux et barème vérifiés par un comptable
          </label>
        </Card>

        <Card title="Services" hint="Pour regrouper les employés (Production, Commercial, Chantier…)">
          <div className="flex gap-2">
            <NativeSelect className="w-40" value={newDept.company} onChange={(e) => setNewDept((x) => ({ ...x, company: e.target.value as Company }))}>
              <option value="realtech">RealTech</option><option value="albouraq">Al Bouraq</option>
            </NativeSelect>
            <Input placeholder="Nom du service" value={newDept.name} onChange={(e) => setNewDept((x) => ({ ...x, name: e.target.value }))} />
            <Button variant="outline" disabled={!newDept.name.trim()} onClick={async () => {
              try { await rhSend('POST', '/departments', newDept); setNewDept((x) => ({ ...x, name: '' })); loadDepts(); } catch (e) { toast.error(errMsg(e)); }
            }}><Plus className="h-4 w-4" /></Button>
          </div>
          <div className="mt-3 divide-y">
            {depts.map((d) => (
              <div key={d.id} className="flex items-center justify-between py-2 text-sm">
                <span>{d.name} <span className="text-xs text-gray-500">· {COMPANIES[d.company]} · {d.employees} employé(s)</span></span>
                <Button size="sm" variant="ghost" className="text-red-600" onClick={async () => {
                  try { await rhSend('DELETE', `/departments/${d.id}`); loadDepts(); } catch (e) { toast.error(errMsg(e)); }
                }}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
          </div>
        </Card>

        {(['realtech', 'albouraq'] as Company[]).map((k) => {
          const c = s.companies[k];
          const set = (f: keyof typeof c) => (e: { target: { value: string } }) => up({ companies: { ...s.companies, [k]: { ...c, [f]: e.target.value } } });
          return (
            <Card key={k} title={`Identité : ${COMPANIES[k]}`} hint="Imprimée sur les bulletins de paie et les contrats">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Raison sociale"><Input value={c.name} onChange={set('name')} /></Field>
                <Field label="Signataire des contrats"><Input value={c.signatory} onChange={set('signatory')} placeholder="Nom et fonction du gérant" /></Field>
                <Field label="Adresse" className="col-span-2"><Input value={c.address} onChange={set('address')} /></Field>
                <Field label="Téléphones"><Input value={c.phones} onChange={set('phones')} /></Field>
                <Field label="NINEA"><Input value={c.ninea} onChange={set('ninea')} /></Field>
                <Field label="N° employeur IPRES"><Input value={c.ipres} onChange={set('ipres')} /></Field>
                <Field label="N° employeur CSS"><Input value={c.css} onChange={set('css')} /></Field>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
