// Gestion immobilière Al Bouraq : types, appels API et formats partagés
import { apiFetch } from '@/lib/api';
import { isNativeApp, openPdfBlob } from '@/lib/native';

export const IMMO_API = '/api/admin/immo';

export type UnitStatus = 'LIBRE' | 'OCCUPE' | 'TRAVAUX' | 'RESERVE';
export type LeaseStatus = 'BROUILLON' | 'ACTIF' | 'PREAVIS' | 'EN_PAUSE' | 'RESILIE' | 'TERMINE';
export type InstallmentStatus = 'A_VENIR' | 'EMISE' | 'PARTIELLE' | 'PAYEE' | 'EN_RETARD' | 'ANNULEE';
export type PayMethod = 'CASH' | 'WAVE' | 'ORANGE_MONEY' | 'FREE_MONEY' | 'TRANSFER' | 'CHEQUE' | 'AUTRE';

export interface Property {
  id: string; name: string; type: string; address: string | null; city: string | null; notes: string | null;
  units?: string; occupied?: string;
}
export interface Unit {
  id: string; property_id: string; property_name?: string; reference: string; type: string; rooms: number | null;
  surface: string | null; floor: string | null; rent_ref: string; charges_ref: string; status: UnitStatus;
  status_note: string | null; notes: string | null;
  lease_id?: string | null; lease_reference?: string | null; lease_status?: LeaseStatus | null; lease_rent?: string | null;
  tenant_id?: string | null; tenant_name?: string | null; tenant_phone?: string | null;
}
export interface Tenant {
  id: string; full_name: string; phone: string; phone2: string | null; email: string | null; id_type: string;
  id_number: string | null; id_doc_url: string | null; address: string | null; profession: string | null; employer: string | null;
  guarantor_name: string | null; guarantor_phone: string | null; emergency_contact: string | null; whatsapp_opt_in: boolean;
  notes: string | null;
  lease_id?: string | null; lease_reference?: string | null; lease_status?: LeaseStatus | null; rent_amount?: string | null;
  unit_ref?: string | null; property_name?: string | null; balance_due?: string; days_late?: number | null;
}
export interface Installment {
  id: string; lease_id: string; seq: number; label: string; period_start: string; period_end: string; due_date: string;
  rent: string; charges: string; vat: string; deposit: string; agency_fees: string; other_fees: string; penalties: string;
  amount_due: string; amount_paid: string; status: InstallmentStatus; invoice_number: string | null; issued_at: string | null;
  invoice_sent_at: string | null; invoice_send_error: string | null; paid_at: string | null; notes: string | null;
  // listes
  tenant_name?: string; tenant_phone?: string; unit_ref?: string; property_name?: string; lease_reference?: string;
}
export interface Payment {
  id: string; receipt_number: string; lease_id: string; amount: string; method: PayMethod; reference: string | null;
  paid_at: string; notes: string | null; receipt_sent_at: string | null; receipt_send_error: string | null;
  cancelled_at: string | null; cancel_reason: string | null; created_by_name?: string | null;
  allocations?: { installment_id: string; amount: string; label: string }[] | null;
  tenant_name?: string; unit_ref?: string; property_name?: string; lease_reference?: string;
}
export interface Lease {
  id: string; reference: string; unit_id: string; tenant_id: string; lease_type: string; start_date: string;
  duration_months: number; end_date: string; tacit_renewal: boolean; frequency: 'MENSUEL' | 'TRIMESTRIEL'; payment_day: number;
  rent_amount: string; charges_amount: string; vat_rate: string; deposit_months: string; deposit_amount: string;
  agency_fees: string; max_occupants: number | null; notice_months: number; clauses: string[]; status: LeaseStatus;
  notice_date: string | null; exit_date: string | null; exit_reason: string | null; notes: string | null;
  // liste
  tenant_name?: string; tenant_phone?: string; unit_ref?: string; unit_type?: string; property_name?: string;
  balance_due?: string; days_late?: number | null; next_due?: string | null;
}
export interface LeaseDetail extends Lease {
  unit: Unit; property: Property; tenant: Tenant;
  installments: Installment[]; payments: Payment[]; charges?: ChargeShare[];
  reminders: { id: string; label: string; kind: string; message: string; status: string; error: string | null; created_at: string }[];
}

// ── Appels API ──────────────────────────────────────────────────────────────
export async function immoGet<T>(path: string): Promise<T> {
  const r = await apiFetch(`${IMMO_API}${path}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j.data as T;
}

export async function immoSend<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const r = await apiFetch(`${IMMO_API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return (j.data ?? j) as T;
}

// Ouvre (ou télécharge) un PDF protégé par la session
export async function openImmoPdf(path: string, filename?: string) {
  const r = await apiFetch(`${IMMO_API}${path}`);
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || 'PDF indisponible');
  }
  const blob = await r.blob();
  if (filename && !isNativeApp()) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  // Nom tiré de l'en-tête du serveur (ex. FL-2026-0001.pdf) pour le partage mobile
  const cd = r.headers.get('content-disposition') || '';
  await openPdfBlob(blob, filename || /filename="?([^";]+)/.exec(cd)?.[1] || 'document.pdf');
}

// ── Formats ─────────────────────────────────────────────────────────────────
export const fcfa = (n: number | string | null | undefined) =>
  `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(n) || 0))} FCFA`;
export const num = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(n) || 0));

export function dateFr(d: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!d) return '—';
  const s = String(d);
  // Date seule : midi UTC pour éviter tout décalage de jour
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00Z`) : new Date(s);
  if (Number.isNaN(t.getTime())) return s;
  return t.toLocaleDateString('fr-FR', { ...opts, timeZone: /^\d{4}-\d{2}-\d{2}$/.test(s) ? 'UTC' : 'Africa/Dakar' });
}
export const todayIso = () => new Date().toISOString().slice(0, 10);
export const initials = (name?: string | null) =>
  (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

export const METHOD_LABELS: Record<PayMethod, string> = {
  CASH: 'Espèces', WAVE: 'Wave', ORANGE_MONEY: 'Orange Money', FREE_MONEY: 'Free Money',
  TRANSFER: 'Virement', CHEQUE: 'Chèque', AUTRE: 'Autre',
};
export const PROPERTY_TYPES: Record<string, string> = {
  IMMEUBLE: 'Immeuble', CITE: 'Cité', VILLA: 'Villa', MAGASIN: 'Magasin', TERRAIN: 'Terrain', AUTRE: 'Autre',
};
export const UNIT_TYPES: Record<string, string> = {
  STUDIO: 'Studio', APPARTEMENT: 'Appartement', VILLA: 'Villa', MAISON: 'Maison', LOCAL: 'Local commercial',
  BUREAU: 'Bureau', MAGASIN: 'Magasin', CHAMBRE: 'Chambre', AUTRE: 'Autre',
};

// Pastilles de statut (couleurs de la planche de composants)
const TONES = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  orange: 'bg-orange-50 text-orange-700 border-orange-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  gray: 'bg-gray-100 text-gray-600 border-gray-200',
  violet: 'bg-violet-50 text-violet-700 border-violet-200',
};
export type Tone = keyof typeof TONES;
export const toneClass = (t: Tone) => TONES[t];

export const UNIT_STATUS: Record<UnitStatus, [string, Tone]> = {
  OCCUPE: ['Occupé', 'green'], LIBRE: ['Libre', 'blue'], TRAVAUX: ['Travaux', 'orange'], RESERVE: ['Réservé', 'violet'],
};
export const LEASE_STATUS: Record<LeaseStatus, [string, Tone]> = {
  ACTIF: ['Actif', 'green'], BROUILLON: ['Brouillon', 'gray'], PREAVIS: ['Préavis', 'orange'],
  EN_PAUSE: ['En pause', 'amber'], RESILIE: ['Résilié', 'red'], TERMINE: ['Terminé', 'gray'],
};
export const INST_STATUS: Record<InstallmentStatus, [string, Tone]> = {
  A_VENIR: ['À venir', 'gray'], EMISE: ['En attente', 'amber'], PARTIELLE: ['Partielle', 'violet'],
  PAYEE: ['Payée', 'green'], EN_RETARD: ['En retard', 'red'], ANNULEE: ['Annulée', 'gray'],
};

export const remaining = (i: Pick<Installment, 'amount_due' | 'amount_paid'>) =>
  Math.max(0, Number(i.amount_due) - Number(i.amount_paid));

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ── Eau et électricité : facture du compteur répartie par personne ──────────
export type ChargeKind = 'EAU' | 'ELECTRICITE';
export const CHARGE_KINDS: Record<ChargeKind, string> = { EAU: 'Eau', ELECTRICITE: 'Électricité' };
export interface ChargeShare {
  id: string; bill_id: string; lease_id: string; persons: number; amount: string; invoice_number: string;
  status: 'EMISE' | 'PAYEE' | 'ANNULEE'; paid_at: string | null; paid_method: PayMethod | null; created_at: string;
  tenant_name?: string; tenant_phone?: string; lease_reference?: string; unit_ref?: string; unit_type?: string; floor?: string | null;
  // vue d'un bail
  kind?: ChargeKind; label?: string; due_date?: string; bill_status?: 'EMISE' | 'ANNULEE';
}
export interface ChargeBill {
  id: string; property_id: string; property_name: string; property_address?: string | null; kind: ChargeKind; label: string;
  period_start: string; period_end: string; provider_ref: string | null; total_amount: string; other_persons: number;
  persons_total: number; per_person: string; due_date: string; notes: string | null; status: 'EMISE' | 'ANNULEE';
  cancel_reason: string | null; created_at: string;
  shares_count?: number; paid_count?: number; billed?: string; collected?: string; shares?: ChargeShare[];
}
export interface ChargePrefill {
  property: { id: string; name: string; address: string | null };
  leases: { lease_id: string; lease_reference: string; status: LeaseStatus; persons: number; persons_known: boolean;
    tenant_name: string; tenant_phone: string; unit_ref: string; unit_type: string; floor: string | null }[];
  last: { kind: ChargeKind; other_persons: number; total_amount: string; period_end: string }[];
}
export const CHARGE_STATUS: Record<ChargeShare['status'], [string, Tone]> = {
  EMISE: ['À payer', 'orange'], PAYEE: ['Payée', 'green'], ANNULEE: ['Annulée', 'gray'],
};

/** Étage saisi librement : « 2 » → « 2e étage », « 0 » → « Rez-de-chaussée ». */
export function floorLabel(f: string | null | undefined) {
  const v = String(f ?? '').trim();
  if (!v) return '';
  if (/^\d+$/.test(v)) { const n = Number(v); return n === 0 ? 'Rez-de-chaussée' : n === 1 ? '1er étage' : `${n}e étage`; }
  return v;
}

/** Même calcul que le serveur : part par personne arrondie au centime, part du logement à l'unité. */
export function splitCharge(total: number, persons: number[], otherPersons: number) {
  const personsTotal = persons.reduce((s, n) => s + n, 0) + otherPersons;
  const perPerson = personsTotal > 0 ? Math.round((total / personsTotal) * 100) / 100 : 0;
  return { personsTotal, perPerson, amounts: persons.map((n) => Math.round(perPerson * n)) };
}
