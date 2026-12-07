// Ressources humaines (RealTech Print et Al Bouraq) : types, appels API et libellés
import { apiFetch } from '@/lib/api';
import { isNativeApp, openPdfBlob } from '@/lib/native';
import type { Tone } from '@/lib/immo';

export const RH_API = '/api/admin/rh';

export type Company = 'realtech' | 'albouraq';
export type EmpStatus = 'ACTIF' | 'SUSPENDU' | 'SORTI';
export type ContractType = 'CDI' | 'CDD' | 'STAGE' | 'PRESTATION';
export type ContractStatus = 'ACTIF' | 'SUSPENDU' | 'TERMINE' | 'RESILIE' | 'RENOUVELE';
export type PayMethod = 'WAVE' | 'ORANGE_MONEY' | 'VIREMENT' | 'ESPECES' | 'CHEQUE';
export type LeaveKind = 'ANNUEL' | 'MALADIE' | 'MATERNITE' | 'PERMISSION' | 'SANS_SOLDE' | 'JUSTIFICATION';
export type ReqStatus = 'EN_ATTENTE' | 'VALIDEE' | 'REFUSEE' | 'ANNULEE' | 'EN_COURS' | 'REMBOURSEE';
export type TodayStatus = 'PRESENT' | 'RETARD' | 'ABSENT' | 'NON_POINTE' | 'CONGE' | 'SORTI';

export interface Allowance { label: string; amount: number; taxable: boolean }
export interface Contract {
  id: string; reference: string; employee_id: string; contract_type: ContractType; position: string | null;
  start_date: string; end_date: string | null; trial_end: string | null; weekly_hours: string; base_salary: string;
  allowances: Allowance[]; work_location: string | null; clauses: string | null; status: ContractStatus;
  renewal_count: number; end_reason: string | null; history: { at?: string; by?: string; action: string; reason?: string; changes?: Record<string, unknown> }[];
}
export interface Employee {
  id: string; company: Company; matricule: string; first_name: string; last_name: string; phone: string; email: string | null;
  gender: 'M' | 'F' | null; birth_date: string | null; address: string | null; id_number: string | null; department_id: string | null;
  position: string | null; is_cadre: boolean; family_parts: string; hire_date: string; status: EmpStatus; exit_date: string | null;
  pay_method: PayMethod; pay_account: string | null; emergency_name: string | null; emergency_phone: string | null; notes: string | null;
  leave_opening_balance: string; user_id: string | null;
  // liste
  department?: string | null; contract_id?: string | null; contract_type?: ContractType | null; base_salary?: string | null;
  contract_end?: string | null; contract_status?: ContractStatus | null; clock_in?: string | null; clock_out?: string | null;
  late_minutes?: number | null; leave_until?: string | null; leave_kind?: LeaveKind | null; today_status?: TodayStatus; has_portal?: boolean;
}
export interface Leave {
  id: string; employee_id: string; kind: LeaveKind; start_date: string; end_date: string; half_day: boolean; days: string;
  justify_type: 'ABSENCE' | 'RETARD' | null; reason: string | null; doc_url: string | null; status: ReqStatus;
  decision_note: string | null; decided_at: string | null; created_at: string;
}
export interface Overtime {
  id: string; employee_id: string; day: string; start_time: string; end_time: string; minutes: number; approved_minutes: number | null;
  kind: 'JOUR' | 'NUIT' | 'DIMANCHE_FERIE'; reason: string; status: ReqStatus; decision_note: string | null; created_at: string;
}
export interface Advance {
  id: string; employee_id: string; kind: 'AVANCE' | 'PRET'; amount: string; months: number; monthly: string; first_period: string;
  repaid: string; reason: string; status: ReqStatus; decision_note: string | null; created_at: string;
  first_name?: string; last_name?: string; position?: string | null; company?: Company;
}
export interface Bonus {
  id: string; employee_id: string; period: string; label: string; amount: string; taxable: boolean; payslip_id: string | null; created_at: string;
  first_name?: string; last_name?: string; position?: string | null; company?: Company;
}
export interface Attendance { day: string; clock_in: string | null; clock_out: string | null; late_minutes: number; source: string; note: string | null }
export interface PayslipRow { id: string; number: string; net: string; gross: string; paid_at: string | null; sent_at: string | null; period: string; run_status: string }
export interface Balance { acquired: number; taken: number; pending: number; remaining: number }
export interface MonthSummary { present: number; late_days: number; late_minutes: number; absences: number; overtime_minutes: number; balance_minutes: number }
export interface EmployeeDetail extends Employee {
  department: string | null; contract: Contract | null; contracts: Contract[]; leaves: Leave[]; overtime: Overtime[];
  advances: Advance[]; bonuses: Bonus[]; payslips: PayslipRow[]; attendance: Attendance[];
  portal: { active: boolean; login?: string; last_login_at?: string | null; code_set_at?: string | null };
  balance: Balance; month: MonthSummary;
}
export interface PayLine { code: string; label: string; base: number | string | null; rate: number | string | null; gain: number; retenue: number; employer: number; ref?: string }
export interface Department { id: string; company: Company; name: string; employees: number }
export interface CompanyIdentity { name: string; address: string; phones: string; ninea: string; ipres: string; css: string; signatory: string }
export interface RhSettings {
  work_start: string; work_end: string; break_minutes: number; workdays: number[]; late_tolerance: number;
  rules: { late_threshold: number; late_deduct_hours: number; late_warning_count: number; absence_deduct_days: number };
  pay_day: number; overtime: { first8: number; beyond8: number; night: number; sunday: number };
  advance_max_pct: number; leave_days_per_month: number; fixed_holidays: string[]; holidays: string[];
  social: { ipres_rg_emp: number; ipres_rg_er: number; ipres_rg_cap: number; ipres_rc_emp: number; ipres_rc_er: number; ipres_rc_cap: number; css_pf: number; css_at: number; css_cap: number; cfce: number };
  tax: { mode: 'bareme' | 'aucun'; abatement_pct: number; abatement_cap: number };
  validated_by_accountant: boolean;
  companies: Record<Company, CompanyIdentity>;
}

// ── Appels API ──────────────────────────────────────────────────────────────
export async function rhGet<T>(path: string): Promise<T> {
  const r = await apiFetch(`${RH_API}${path}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j.data as T;
}
export async function rhSend<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const r = await apiFetch(`${RH_API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return (j.data ?? j) as T;
}
export async function openRhPdf(path: string, filename?: string) {
  const r = await apiFetch(`${RH_API}${path}`);
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || 'PDF indisponible');
  }
  const blob = await r.blob();
  const cd = r.headers.get('content-disposition') || '';
  const name = filename || /filename="?([^";]+)/.exec(cd)?.[1] || 'document.pdf';
  if (!isNativeApp() && filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  await openPdfBlob(blob, name);
}

// ── Libellés ────────────────────────────────────────────────────────────────
export const COMPANIES: Record<Company, string> = { realtech: 'RealTech Print', albouraq: 'Al Bouraq Construction' };
export const CONTRACT_TYPES: Record<ContractType, string> = { CDI: 'CDI', CDD: 'CDD', STAGE: 'Stage', PRESTATION: 'Prestation' };
export const PAY_METHODS: Record<PayMethod, string> = { WAVE: 'Wave', ORANGE_MONEY: 'Orange Money', VIREMENT: 'Virement', ESPECES: 'Espèces', CHEQUE: 'Chèque' };
export const LEAVE_KINDS: Record<LeaveKind, string> = {
  ANNUEL: 'Congé annuel', MALADIE: 'Congé maladie', MATERNITE: 'Congé maternité', PERMISSION: 'Permission',
  SANS_SOLDE: 'Congé sans solde', JUSTIFICATION: 'Justification',
};
export const OT_KINDS = { JOUR: 'Jour', NUIT: 'Nuit', DIMANCHE_FERIE: 'Dimanche / férié' } as const;
export const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export const EMP_STATUS: Record<EmpStatus, [string, Tone]> = { ACTIF: ['Actif', 'green'], SUSPENDU: ['Suspendu', 'amber'], SORTI: ['Sorti', 'gray'] };
export const CONTRACT_STATUS: Record<ContractStatus, [string, Tone]> = {
  ACTIF: ['Actif', 'green'], SUSPENDU: ['Suspendu', 'amber'], TERMINE: ['Terminé', 'gray'], RESILIE: ['Résilié', 'red'], RENOUVELE: ['Renouvelé', 'blue'],
};
export const REQ_STATUS: Record<ReqStatus, [string, Tone]> = {
  EN_ATTENTE: ['En attente', 'amber'], VALIDEE: ['Validée', 'green'], REFUSEE: ['Refusée', 'red'], ANNULEE: ['Annulée', 'gray'],
  EN_COURS: ['En cours', 'blue'], REMBOURSEE: ['Remboursée', 'green'],
};
export const TODAY_STATUS: Record<TodayStatus, [string, Tone]> = {
  PRESENT: ['Présent', 'green'], RETARD: ['En retard', 'orange'], ABSENT: ['Absent', 'red'], NON_POINTE: ['Pas encore pointé', 'gray'],
  CONGE: ['En congé', 'violet'], SORTI: ['Sorti', 'gray'],
};
export const RUN_STATUS: Record<string, [string, Tone]> = { BROUILLON: ['Brouillon', 'gray'], VALIDEE: ['Validée', 'blue'], PAYEE: ['Payée', 'green'] };

// ── Formats ─────────────────────────────────────────────────────────────────
export const fullName = (e: { first_name?: string; last_name?: string }) => `${e.first_name || ''} ${e.last_name || ''}`.trim();
export const hhmm = (ts: string | null | undefined) =>
  ts ? new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }) : '—';
export const hours = (min: number | null | undefined) => {
  const m = Math.round(Math.abs(Number(min) || 0));
  const h = Math.floor(m / 60);
  return `${h} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`;
};
export const monthLabel = (p: string) =>
  new Date(`${p}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const todayDakar = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dakar' }).format(new Date());
export const currentPeriod = () => todayDakar().slice(0, 7);
export const shiftPeriod = (p: string, n: number) => {
  const [y, m] = p.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
export const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86400000);
