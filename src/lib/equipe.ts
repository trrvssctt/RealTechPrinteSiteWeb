// Application des employés (/equipe) : même session que le portail employé
// (jeton « portalToken »), plus un code de déverrouillage à 4 chiffres gardé
// sur le téléphone.
import { API_BASE } from '@/lib/api';
import { PORTAL_TOKEN, pGet, pSend, portalToken, type PortalMe } from '@/lib/portail';
import type { Invoice } from '@/lib/invoiceTemplate';

export type EquipeMe = PortalMe & { can_work: boolean };

export interface EquipeHome {
  can_work: boolean;
  pending: { count: number; first: string | null };
  to_deliver?: { count: number; names: string[] };
  to_collect?: { count: number; due: number };
  low_stock?: { count: number; out: number };
  today?: { sales: number; sold: number; collected: number };
}

export interface EquipeNotif {
  id: string; kind: 'leave' | 'overtime' | 'advance' | 'depense' | 'order' | 'stock' | 'staff' | 'cash';
  tone: 'green' | 'red' | 'blue' | 'orange'; title: string; body: string; at: string; link: string | null;
}

export const getHome = () => pGet<EquipeHome>('/home');
export const getNotifications = () => pGet<EquipeNotif[]>('/notifications');

// ─── Notifications lues (sur ce téléphone) ──────────────────────────────────
const SEEN_KEY = 'equipe.notifSeen';
export const notifSeenAt = () => Number(localStorage.getItem(SEEN_KEY) || 0);
export const markNotifsSeen = () => localStorage.setItem(SEEN_KEY, String(Date.now()));
export const isUnread = (n: EquipeNotif) => new Date(n.at).getTime() > notifSeenAt();

// ─── Code de déverrouillage (4 chiffres) ────────────────────────────────────
// Seul un condensé salé est gardé ; le jeton de session reste la vraie clé.
const PIN_KEY = 'equipe.pin';
const UNLOCKED_KEY = 'equipe.unlockedAt';
const LOCK_AFTER_MS = 2 * 60 * 1000; // verrouille après 2 minutes en arrière-plan
const BIO_KEY = 'equipe.biometric';

async function digest(pin: string, salt: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const hasPin = () => !!localStorage.getItem(PIN_KEY);
export async function setPin(pin: string) {
  const salt = crypto.getRandomValues(new Uint32Array(2)).join('-');
  localStorage.setItem(PIN_KEY, JSON.stringify({ salt, hash: await digest(pin, salt) }));
  markUnlocked();
}
export async function checkPin(pin: string) {
  try {
    const { salt, hash } = JSON.parse(localStorage.getItem(PIN_KEY) || '{}');
    return !!salt && (await digest(pin, salt)) === hash;
  } catch { return false; }
}
export const markUnlocked = () => sessionStorage.setItem(UNLOCKED_KEY, String(Date.now()));
export const touchUnlocked = () => { if (sessionStorage.getItem(UNLOCKED_KEY)) markUnlocked(); };
export function isLocked() {
  if (!hasPin()) return false;
  const at = Number(sessionStorage.getItem(UNLOCKED_KEY) || 0);
  return !at || Date.now() - at > LOCK_AFTER_MS;
}
export const biometricWanted = () => localStorage.getItem(BIO_KEY) === '1';
export const setBiometricWanted = (on: boolean) => localStorage.setItem(BIO_KEY, on ? '1' : '0');

/** Oublie la session et le code (déconnexion, « Ce n'est pas moi »). */
export function forgetDevice() {
  localStorage.removeItem(PORTAL_TOKEN);
  localStorage.removeItem(PIN_KEY);
  localStorage.removeItem(BIO_KEY);
  localStorage.removeItem(SEEN_KEY);
  sessionStorage.removeItem(UNLOCKED_KEY);
}

export const firstName = (me: { first_name: string }) => me.first_name.split(' ')[0];
export const fullName = (me: { first_name: string; last_name: string }) => `${me.first_name} ${me.last_name}`.trim();

// ─── Ventes (phase 2) ───────────────────────────────────────────────────────
// Lectures : /api/portail/work/… ; écritures : routes admin existantes, même jeton.
export async function aSend<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${portalToken() || ''}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(`${API_BASE}/api/admin${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) {
    localStorage.removeItem(PORTAL_TOKEN);
    window.location.href = '/equipe/connexion';
  }
  if (!r.ok) throw new Error(frError(j.error) || `Erreur ${r.status}`);
  return (j.data ?? j.client ?? j) as T;
}
// Quelques messages techniques de l'API traduits pour l'écran
function frError(e?: string) {
  if (!e) return e;
  if (e === 'phone already exists') return 'Ce numéro de téléphone a déjà un client';
  if (e === 'email already exists') return 'Cet e-mail a déjà un client';
  if (e === 'full_name required') return 'Le nom du client est obligatoire';
  if (e === 'phone required') return 'Le téléphone du client est obligatoire';
  return e;
}
export const wGet = <T>(path: string) => pGet<T>(`/work${path}`);
export const wSend = <T>(path: string, body?: unknown) => pSend<T>('POST', `/work${path}`, body);

export type Delivery = 'full' | 'partial' | 'none';
export interface OrderCard {
  id: string; status: 'pending' | 'in_progress' | 'completed' | 'cancelled'; total: number; paid: number; placed_at: string;
  client_id: string | null; client_name: string; client_phone: string | null; delivery: Delivery; n_items: number;
  last_method: string | null; sale_type: string | null; cancel_requested: boolean;
}
export interface OrderItem { id: number; product_id: string | null; service_id: string | null; name: string; unit_price: number; quantity: number; total: number; image_url: string | null; delivered_qty: number | null }
export interface OrderDetail extends OrderCard {
  created_by_name: string | null; client_address: string | null; discount: number; notes: string | null;
  completed_at: string | null; cancelled_at: string | null; cancel_reason: string | null;
  items: OrderItem[];
  payments: { id: string; method: string | null; amount: number; paid_at: string; by_name: string | null }[];
  deliveries: { at: string; by: string | null; handed_to: string | null; proof_url: string | null; items: { product_id: string; name: string | null; qty: number }[] }[];
  invoice: { id: string; invoice_number: string } | null;
  cancel_request: { id: string; status: string; reason_code: string; reason: string; decision_note: string | null; created_at: string; decided_at: string | null; by_name: string | null } | null;
}
export interface ClientRow { id: string; full_name: string; phone: string | null; address: string | null; orders: number; due: number; last_order_at: string | null }
export interface ClientDetail { id: string; full_name: string; phone: string | null; email: string | null; address: string | null; orders: number; spent: number; due: number; recent: OrderCard[] }
export interface CatalogProduct { id: string; name: string; sku: string | null; price: number; stock: number; image_url: string | null }
export interface CatalogService { id: string; name: string; price: number }
export interface InvoiceRow {
  id: string; invoice_number: string; invoice_type: 'definitive' | 'acompte' | 'proforma'; status: 'issued' | 'converted' | 'cancelled';
  order_id: string | null; converted_order_id: string | null; issued_at: string; client: Invoice['client']; total_amount: number; paid: number;
}

export const orderRef = (id: string) => `CMD-${id.slice(0, 8).toUpperCase()}`;
export const due = (o: { total: number; paid: number }) => Math.max(0, Math.round(o.total - o.paid));
export const paidPct = (o: { total: number; paid: number }) => (o.total > 0 ? Math.min(100, Math.round((o.paid / o.total) * 100)) : 100);
/** Montant court à la façon des maquettes : « 133 500 F ». */
export const F = (n: number | string | null | undefined) =>
  `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(n) || 0)).replace(/[\u202f\u00a0]/g, ' ')} F`;

export type OrderTone = 'blue' | 'orange' | 'green' | 'gray' | 'violet';
/** État affiché d'une vente : ce qu'il reste à faire d'abord. */
export function orderState(o: OrderCard): { label: string; tone: OrderTone } {
  if (o.status === 'cancelled') return { label: 'Annulée', tone: 'gray' };
  if (o.cancel_requested) return { label: 'Annulation demandée', tone: 'violet' };
  if (o.delivery !== 'full') return { label: o.delivery === 'partial' ? 'Livrée en partie' : 'À livrer', tone: 'blue' };
  if (due(o) > 0) return { label: 'À encaisser', tone: 'orange' };
  return { label: 'Livrée', tone: 'green' };
}

export const PAY_METHODS = [
  { id: 'cash', label: 'Espèces' },
  { id: 'wave', label: 'Wave' },
  { id: 'orange_money', label: 'Orange Money' },
  { id: 'transfer', label: 'Virement' },
  { id: 'cheque', label: 'Chèque' },
] as const;
export type PayMethodId = typeof PAY_METHODS[number]['id'];
export const payName = (m: string | null | undefined) =>
  PAY_METHODS.find((p) => p.id === m)?.label || ({ card: 'Carte', especes: 'Espèces', om: 'Orange Money', virement: 'Virement' } as Record<string, string>)[m || ''] || m || '';

/** Lien WhatsApp vers un numéro sénégalais (9 chiffres → +221). */
export const waLink = (phone: string, text?: string) =>
  `https://wa.me/${phone.replace(/\D/g, '').replace(/^(?!221)(\d{9})$/, '221$1')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
/** « 774551290 » → « 77 455 12 90 » (numéros sénégalais), sinon tel quel. */
export const fmtPhone = (p: string | null | undefined) => {
  if (!p) return '';
  const d = p.replace(/\D/g, '').replace(/^221(?=\d{9}$)/, '');
  return d.length === 9 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7)}` : p;
};
export const telLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

// ─── Stock (phase 3) ────────────────────────────────────────────────────────
export interface ProductCard {
  id: string; name: string; sku: string | null; price: number; stock: number; threshold: number; image_url: string | null;
  is_active: boolean; category_name: string | null; delete_requested: boolean;
}
export interface ProductDetail extends ProductCard {
  short_description: string | null; description: string | null; tva_rate: number | null; featured: boolean; images: string[];
  movements: { id: string; at: string; label: string; delta: number; by: string | null; reason: string | null }[];
  delete_request: { id: string; status: string; reason_code: string; reason: string | null; decision_note: string | null; created_at: string; by_name: string | null } | null;
}
export interface Category { id: number; name: string; products: number }
export type LineStatus = 'A_COMPTER' | 'CONFORME' | 'APPLIQUE' | 'EN_ATTENTE' | 'REFUSE';
export interface InventorySummary {
  id: string; label: string; status: 'EN_COURS' | 'TERMINE' | 'ANNULE'; started_at: string; finished_at: string | null; started_by_name: string | null;
  total: number; counted: number; ok: number; gaps: number; waiting: number; refused: number;
}
export interface InventoryLine {
  id: string; product_id: string; name: string; sku: string | null; image_url: string | null; price: number; stock: number;
  expected: number | null; counted: number | null; reason: string | null; status: LineStatus;
}
export interface Inventory extends InventorySummary { lines: InventoryLine[]; mine: boolean }

export type StockTone = 'green' | 'orange' | 'red';
export function stockState(p: { stock: number; threshold: number }): { label: string; tone: StockTone } {
  if (p.stock <= 0) return { label: 'Rupture', tone: 'red' };
  if (p.stock <= p.threshold) return { label: 'Stock bas', tone: 'orange' };
  return { label: 'En stock', tone: 'green' };
}
/** Écart important : validé par le patron (mêmes règles que le serveur). */
export const BIG_GAP = { units: 5, value: 100000 };
export const isBigGap = (diff: number, price: number) => Math.abs(diff) > BIG_GAP.units || Math.abs(diff) * price > BIG_GAP.value;
export const COUNT_REASONS = [
  { id: 'erreur_comptage', label: 'Erreur de saisie' },
  { id: 'casse', label: 'Casse' },
  { id: 'perte', label: 'Perte' },
  { id: 'vol', label: 'Vol' },
  { id: 'oubli_vente', label: 'Oubli de vente' },
  { id: 'trouve', label: 'Article retrouvé' },
  { id: 'autre', label: 'Autre' },
] as const;

/** Photo de produit : recadrée en carré (centre), réduite, puis envoyée. */
export async function uploadProductPhoto(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const out = Math.min(1200, side);
      const c = document.createElement('canvas');
      c.width = out;
      c.height = out;
      c.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('Image illisible : envoyez une photo JPG ou PNG'));
    img.src = url;
  });
  return (await pSend<{ url: string }>('POST', '/upload', { image: dataUrl, folder: 'produits' })).url;
}
export const wPatch = <T>(path: string, body?: unknown) => pSend<T>('PATCH', `/work${path}`, body);

// ─── Dépenses (phase 4 : E24, E25) ──────────────────────────────────────────
export type ExpenseTile = 'transport' | 'carburant' | 'fournitures' | 'repas' | 'electricite' | 'autre';
export interface MyExpense {
  id: string; description: string; amount: number; categorie: string; statut: 'en_attente' | 'valide' | 'rejete' | 'annule';
  commentaire_admin: string | null; reject_code: string | null; created_at: string; validated_at: string | null;
  receipt_url: string | null; no_receipt_reason: string | null; paid_with: 'caisse' | 'perso'; reimbursed_at: string | null; order_id: string | null; retenue: boolean;
}
export const EXPENSE_TILES: { id: ExpenseTile; label: string; categorie: string }[] = [
  { id: 'transport', label: 'Transport', categorie: 'Transport / Livraison' },
  { id: 'carburant', label: 'Carburant', categorie: 'Carburant' },
  { id: 'fournitures', label: 'Fournitures', categorie: 'Fournitures de bureau' },
  { id: 'repas', label: 'Repas', categorie: 'Alimentation / Repas' },
  { id: 'electricite', label: 'Électricité', categorie: 'Électricité' },
  { id: 'autre', label: 'Autre', categorie: 'Autre' },
];
export const tileOfCategorie = (c: string | null | undefined): ExpenseTile => EXPENSE_TILES.find((t) => t.categorie === c)?.id || 'autre';

/** Photo de reçu : réduite (1600 px max, sans recadrage), puis envoyée. */
export async function uploadReceiptPhoto(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => reject(new Error('Image illisible : envoyez une photo JPG ou PNG'));
    img.src = url;
  });
  return (await pSend<{ url: string }>('POST', '/upload', { image: dataUrl, folder: 'recus' })).url;
}
