// Application mobile du patron : appels /api/admin/mobile et types partagés
import { apiFetch } from '@/lib/api';

export const MOBILE_API = '/api/admin/mobile';

export async function mGet<T>(path: string): Promise<T> {
  const r = await apiFetch(`${MOBILE_API}${path}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j as T;
}

export async function mSend<T>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const r = await apiFetch(`${MOBILE_API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j as T;
}

export type Company = 'realtech' | 'albouraq';

export interface ActivityEvent {
  id: number;
  company: Company;
  type: string;
  title: string;
  body: string | null;
  amount: number | null;
  entity_type: string | null;
  entity_id: string | null;
  actor: string | null;
  created_at: string;
  unread: boolean;
}

export interface FeedPage { data: ActivityEvent[]; next_before: number | null; last_read_id: number }

export interface DayReport {
  date: string;
  ventes: { nb: number; ca: number; ca_produits: number; ca_services: number; marge: number; en_attente: number; annulees: number };
  encaissements: { total: number; ventes_du_jour: number; recouvre: number; nb: number; par_moyen: { moyen: string; montant: number }[] };
  recouvrement: { nb: number; montant: number; top: { client: string; total: number; paye: number; reste: number; placed_at: string }[] };
  depenses: { total: number; par_categorie: { categorie: string; nb: number; montant: number }[]; en_attente: { nb: number; montant: number } };
  employes: { employe: string; ventes: number; montant_ventes: number; encaisse: number }[];
  solde_caisse: number;
}

export interface Overview {
  date: string;
  realtech: {
    jour: DayReport;
    semaine: { date: string; ca: number; encaisse: number }[];
    mois: { ca: number; ca_prec: number; nb: number };
    stock_bas: { id: string; name: string; stock: number; threshold: number }[];
  };
  albouraq: null | {
    month: { collected: number; expected: number };
    arrears: { total: number; tenants: number };
    occupancy: { units: number; occupied: number };
  };
}

// Variation en % (null si pas de base de comparaison)
export const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);

// « il y a 5 min », « hier à 14:02 », « 3 déc. »
export function timeAgo(iso: string) {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' });
  const day = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: 'Africa/Dakar' });
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (day(d) === day(today)) return `aujourd'hui à ${time}`;
  if (day(d) === day(yesterday)) return `hier à ${time}`;
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Africa/Dakar' });
}

export const PAY_LABELS: Record<string, string> = {
  wave: 'Wave', orange_money: 'Orange Money', om: 'Orange Money', cash: 'Espèces', especes: 'Espèces',
  card: 'Carte', transfer: 'Virement', virement: 'Virement', cheque: 'Chèque', free_money: 'Free Money', autre: 'Autre',
};
export const payLabel = (m: string) => PAY_LABELS[m?.toLowerCase?.()] || m;
