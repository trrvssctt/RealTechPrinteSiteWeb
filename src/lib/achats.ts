// Achats et fournisseurs : types, appels API et libellés partagés
import { apiFetch } from '@/lib/api';
import { openPdfBlob } from '@/lib/native';
import { useEffect, useState } from 'react';
import type { Tone } from '@/lib/immo';

export const ACHATS_API = '/api/admin/achats';

export type SupplierKind = 'LOCAL' | 'IMPORTATEUR' | 'ETRANGER' | 'CONFRERE';
export type Currency = 'XOF' | 'USD' | 'EUR' | 'CNY';
export type PaymentTerms = 'COMPTANT' | 'ACOMPTE' | 'CREDIT';
export type PoStatus = 'BROUILLON' | 'A_VALIDER' | 'ENVOYE' | 'PARTIEL' | 'RECU' | 'SOLDE' | 'ANNULE';
export type SupplierPayMethod = 'cash' | 'wave' | 'orange_money' | 'transfer' | 'cheque';

export interface Supplier {
  id: string; name: string; kind: SupplierKind; company: 'realtech' | 'albouraq' | 'both';
  contact_name: string | null; phone: string | null; phone2: string | null; email: string | null;
  address: string | null; city: string | null; country: string; currency: Currency;
  payment_terms: PaymentTerms; deposit_pct: string | null; credit_days: number | null; lead_days: number | null;
  notes: string | null; status: 'ACTIF' | 'ARCHIVE'; created_at: string;
  // liste
  product_count?: number; open_orders?: number; balance_due?: string; last_purchase?: string | null;
}
export interface SupplierProduct {
  id: string; supplier_id: string; product_id: string; supplier_ref: string | null; last_price: string | null;
  last_currency: Currency | null; last_cost: string | null; last_date: string | null; is_primary: boolean;
  product_name?: string; sku?: string | null; stock?: number; threshold?: number | null; sale_price?: string;
}
export interface SupplierPayment {
  id: string; supplier_id: string; purchase_order_id: string | null; amount: string; method: SupplierPayMethod;
  paid_on: string; reference: string | null; receipt_url: string | null; depense_id: string | null;
  status: 'ACTIF' | 'ANNULE'; cancel_reason?: string | null; created_at: string;
  created_by_name?: string | null; purchase_order_number?: string | null;
}
export interface PoListItem {
  id: string; number: string; company: 'realtech' | 'albouraq'; source: string; order_date: string;
  expected_date: string | null; currency: Currency; subtotal: string; total_xof: string; status: PoStatus;
  due_date: string | null; created_at: string; rejected_reason: string | null;
  supplier_id: string; supplier_name: string; supplier_kind: SupplierKind;
  amount_paid: string; received_value: string; qty_received: number; qty_total: number; line_count: number;
  is_late: boolean; is_payment_late: boolean; created_by_name: string | null;
}
export interface PoLine {
  id: string; position: number; product_id: string | null; label: string; supplier_ref: string | null;
  quantity: number; unit_price: string; landed_unit_cost: string; qty_received: number; qty_refused: number;
  product_stock?: number | null; product_sku?: string | null;
}
export interface Reception {
  id: string; received_on: string; received_by_name: string | null; delivery_note_ref: string | null;
  photo_url: string | null; notes: string | null; created_at: string;
  lines: { po_line_id: string; qty_received: number; qty_refused: number; refuse_reason: string | null; unit_cost: string }[];
}
export interface PurchaseOrder {
  id: string; number: string; company: 'realtech' | 'albouraq'; source: string; supplier_id: string;
  supplier_name: string; supplier_kind: SupplierKind; supplier_phone: string | null; supplier_country: string | null;
  payment_terms: PaymentTerms; deposit_pct: string | null; credit_days: number | null; lead_days: number | null;
  order_date: string; expected_date: string | null; currency: Currency; exchange_rate: string;
  fees_transport: string; fees_customs: string; fees_forwarder: string; fees_other: string;
  subtotal: string; total_xof: string; status: PoStatus; notes: string | null;
  supplier_invoice_ref: string | null; supplier_invoice_url: string | null; due_date: string | null;
  created_by_name: string | null; validated_by_name: string | null; submitted_at: string | null; validated_at: string | null;
  rejected_reason: string | null; cancel_reason: string | null; cancelled_at: string | null; received_at: string | null;
  created_at: string;
  amount_paid: number; remaining: number; due: number; received_value: string;
  lines: PoLine[]; receptions: Reception[]; payments: SupplierPayment[]; approval_threshold: number;
}
export interface ReorderRow {
  product_id: string; name: string; sku: string | null; stock: number; threshold: number; purchase_price: string | null;
  supplier_id: string | null; supplier_name: string | null; supplier_kind: SupplierKind | null; supplier_currency: Currency | null;
  last_price: string | null; last_currency: Currency | null; last_cost: string | null; supplier_ref: string | null;
  on_order: number; suggested: number;
}
export interface AchatsSummary {
  suppliers: { active: number; archived: number; local: number; importateur: number; etranger: number; confrere: number };
  orders: { to_validate: number; sent: number; partial: number; late: number; expected_today: number };
  due: { total: number; suppliers: number };
  stock: { out_of_stock: number; low: number };
  late_orders: { id: string; number: string; supplier_name: string; days: number }[];
  approval_threshold: number;
}
export interface CatalogProduct { id: string; name: string; sku?: string | null; stock?: number; purchase_price?: string | number | null }

// ── Appels API ──────────────────────────────────────────────────────────────
export async function achatsGet<T>(path: string): Promise<T> {
  const r = await apiFetch(`${ACHATS_API}${path}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j.data as T;
}

export async function achatsSend<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const r = await apiFetch(`${ACHATS_API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return (j.data ?? j) as T;
}

// Photo (bon de livraison, reçu, facture) envoyée en data URL
export async function achatsUpload(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error(`« ${file.name} » n'est pas une image`);
  if (file.size > 5 * 1024 * 1024) throw new Error('Image trop volumineuse (5 Mo au plus)');
  const image = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Lecture du fichier impossible'));
    reader.readAsDataURL(file);
  });
  const r = await achatsSend<{ url: string }>('POST', '/upload', { image });
  return r.url;
}

// PDF du bon de commande : onglet sur le web, partage (WhatsApp…) dans l'application
export async function openPoPdf(id: string, number: string) {
  const r = await apiFetch(`${ACHATS_API}/orders/${id}/pdf`);
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || 'PDF indisponible');
  }
  await openPdfBlob(await r.blob(), `Bon_Commande_${number}.pdf`);
}

// Catalogue : liste admin, sinon liste publique (employés)
export async function loadCatalog(): Promise<CatalogProduct[]> {
  const admin = await apiFetch('/api/products/all?limit=1000');
  if (admin.ok) {
    const j = await admin.json().catch(() => ({}));
    return (j.data || []).filter((p: { is_active?: boolean }) => p.is_active !== false);
  }
  const pub = await apiFetch('/api/products?limit=1000');
  const j = await pub.json().catch(() => ({}));
  return j.data || [];
}

// ── Libellés ────────────────────────────────────────────────────────────────
export const KIND: Record<SupplierKind, [string, Tone]> = {
  LOCAL: ['Local', 'gray'], IMPORTATEUR: ['Importateur', 'blue'], ETRANGER: ['Étranger', 'violet'], CONFRERE: ['Confrère', 'orange'],
};
export const PO_STATUS: Record<PoStatus, [string, Tone]> = {
  BROUILLON: ['Brouillon', 'gray'], A_VALIDER: ['À valider', 'orange'], ENVOYE: ['Envoyé', 'blue'],
  PARTIEL: ['Partiellement reçu', 'violet'], RECU: ['Reçu', 'green'], SOLDE: ['Soldé', 'green'], ANNULE: ['Annulé', 'red'],
};
export const CURRENCY_LABEL: Record<Currency, string> = { XOF: 'F CFA', USD: 'Dollar US', EUR: 'Euro', CNY: 'Yuan (CNY)' };
export const CURRENCY_SYMBOL: Record<Currency, string> = { XOF: 'F', USD: '$', EUR: '€', CNY: '¥' };
export const TERMS_LABEL: Record<PaymentTerms, string> = { COMPTANT: 'Comptant', ACOMPTE: 'Acompte', CREDIT: 'Crédit' };
export const COMPANY_LABEL: Record<string, string> = { realtech: 'RealTech Print', albouraq: 'Al Bouraq', both: 'Les deux' };
export const PAY_METHODS: { value: SupplierPayMethod; label: string }[] = [
  { value: 'cash', label: 'Espèces' }, { value: 'wave', label: 'Wave' }, { value: 'orange_money', label: 'Orange Money' },
  { value: 'transfer', label: 'Virement' }, { value: 'cheque', label: 'Chèque' },
];
export const PAY_LABEL = Object.fromEntries(PAY_METHODS.map((m) => [m.value, m.label])) as Record<SupplierPayMethod, string>;
export const REFUSE_REASONS = ['Abîmé', 'Abîmé (humidité)', 'Mauvaise référence', 'Quantité en trop', 'Date dépassée', 'Autre'];

export function termsText(s: Pick<Supplier, 'payment_terms' | 'deposit_pct' | 'credit_days'>) {
  if (s.payment_terms === 'ACOMPTE') return `Acompte ${Number(s.deposit_pct) || 0} %`;
  if (s.payment_terms === 'CREDIT') return `Crédit ${s.credit_days || 0} jours`;
  return 'Comptant';
}

// Montant dans la devise du bon : « ¥ 63 000 », « 212 500 F »
export function inCurrency(n: number | string | null | undefined, c: Currency) {
  const v = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(Number(n) || 0);
  return c === 'XOF' ? `${v} F` : `${CURRENCY_SYMBOL[c]} ${v}`;
}
export const pct = (part: number, total: number) => (total > 0 ? Math.min(100, Math.round((part / total) * 100)) : 0);

// Patron ou employé (sans redirection) : certaines actions sont réservées au patron
export function useIsAdmin() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => {
    apiFetch('/api/users/me').then((r) => r.json()).then((j) => {
      const roles: string[] = (j.user?.roles || []).map((x: unknown) => String(x).toLowerCase());
      setAdmin(roles.includes('admin'));
    }).catch(() => setAdmin(false));
  }, []);
  return admin;
}
