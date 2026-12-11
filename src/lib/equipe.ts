// Application des employés (/equipe) : même session que le portail employé
// (jeton « portalToken »), plus un code de déverrouillage à 4 chiffres gardé
// sur le téléphone.
import { PORTAL_TOKEN, pGet, type PortalMe } from '@/lib/portail';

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
  id: string; kind: 'leave' | 'overtime' | 'advance' | 'depense' | 'order' | 'stock';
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
