// Supervision des employés par le patron (/api/admin/equipe) : S1 à S12
import { apiFetch } from '@/lib/api';
import type { ExpenseTile } from '@/lib/equipe';

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const r = await apiFetch(`/api/admin/equipe${path}`, method === 'GET' ? undefined : {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j.data as T;
}
export const sGet = <T>(path: string) => call<T>('GET', path);
export const sPost = <T>(path: string, body?: unknown) => call<T>('POST', path, body);

export type Range = 'day' | 'week' | 'month';
export type PresenceState = 'present' | 'late' | 'absent' | 'leave' | 'excused' | 'off' | 'not_yet';
export interface Presence { state: PresenceState; clock_in: string | null; clock_out: string | null; late_minutes: number }
export interface Member { employee_id: string; user_id: string; first_name: string; last_name: string; name: string; position: string | null; phone: string | null }
export interface TeamRow extends Member { presence: Presence; sales: number; collected: number; spent: number }
export interface Team { range: Range; updated_at: string; present: number; expected: number; collected: number; spent: number; watch_today: number; rows: TeamRow[] }

export type FeedIcon = 'sale' | 'cash' | 'delivery' | 'expense' | 'clock' | 'late' | 'product' | 'inventory' | 'cancel';
export interface FeedItem {
  id: string; at: string; u: string; group: 'ventes' | 'depenses' | 'stock' | 'presence'; icon: FeedIcon; title: string; body: string | null;
  link?: string | null; attachment?: { label: string; url: string | null; warn?: boolean } | null; who?: string; who_name?: string;
}
export interface EmployeeActivity extends Member, Omit<TeamRow, keyof Member> {
  range: Range; products: number; inventories: number; requests: number; items: FeedItem[];
}
export interface WatchItem { id: string; kind: 'no_receipt' | 'cash' | 'absence' | 'inventory'; at: string; title: string; body: string; action: { label: string; to?: string; tel?: string } }

export interface TeamExpense {
  id: string; description: string; amount: number; categorie: string; category: string; tile: ExpenseTile; statut: 'en_attente' | 'valide' | 'rejete' | 'annule';
  created_at: string; validated_at: string | null; commentaire_admin: string | null; reject_code: string | null;
  receipt_url: string | null; receipt_source: 'camera' | 'galerie' | 'lien' | null; no_receipt_reason: string | null;
  paid_with: 'caisse' | 'perso'; order_id: string | null; reimbursed_at: string | null; retenue_id: string | null; source: 'web' | 'app';
  created_by: string; employee: string | null; decided_by_name: string | null;
}
export interface ExpenseList { rows: TeamExpense[]; pending_total: number; pending: number; month_total: number; people: { user_id: string; first_name: string }[] }
export interface ExpenseDetail extends TeamExpense {
  first_name: string; order: { id: string; ref: string; client: string | null } | null;
  checks: { ok: boolean | null; text: string }[]; month: { n: number; total: number };
}
export interface ExpenseSummary {
  period: 'month' | 'prev' | 'year'; month: string; prev_month: string; total: number; prev_total: number; count: number; no_receipt: number; rejected: number;
  per: { user_id: string; name: string; total: number; no_receipt: number; categories: { category: string; tile: ExpenseTile; total: number }[] }[];
}
export const REJECT_REASONS = [
  { id: 'illisible', label: 'Reçu illisible ou absent', hint: 'Demander une nouvelle photo' },
  { id: 'non_prevue', label: 'Dépense non prévue', hint: 'À voir avec moi avant' },
  { id: 'trop_eleve', label: 'Montant trop élevé', hint: 'Ne correspond pas au prix habituel' },
  { id: 'autre', label: 'Autre', hint: 'Expliquez dans le message' },
] as const;

export interface DeliveryProof {
  id: string; ref: string; client: string | null; status: string; delivery_status: 'full' | 'partial' | 'none';
  total: number; paid: number; due: number; count: number; index: number;
  entry: { at: string; by: string | null; by_user_id: string | null; handed_to: string | null; proof_url: string | null; items: { name: string; qty: number }[]; collected: number } | null;
  items: { name: string; qty: number }[]; payments: { amount: number; method: string; at: string; by: string | null }[];
  steps: { done: boolean; title: string; at: string | null; sub: string | null }[];
}
export interface CashMove { id: string; at: string; kind: 'in' | 'out' | 'handover'; title: string; sub: string | null; amount: number; link: string | null }
export interface EmployeeCash extends Member { since: string; collected: number; spent: number; handed: number; owed: number; last_cash_at: string | null; moves: CashMove[] }

// Heures et jours, fuseau de Dakar
export const hm = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit' }) : '';
export const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const key = (x: Date) => x.toLocaleDateString('fr-CA', { timeZone: 'Africa/Dakar' });
  const today = new Date();
  const yest = new Date(Date.now() - 86400000);
  if (key(d) === key(today)) return "Aujourd'hui";
  if (key(d) === key(yest)) return 'Hier';
  return d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar', weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
};
export const whenLabel = (iso: string) => {
  const day = dayLabel(iso);
  return `${day === "Aujourd'hui" || day === 'Hier' ? day : new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar', day: 'numeric', month: 'short' })} ${hm(iso)}`;
};
