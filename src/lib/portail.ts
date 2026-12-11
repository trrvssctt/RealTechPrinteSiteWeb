// Portail employé : session distincte de l'admin (jeton « portalToken »)
import { API_BASE } from '@/lib/api';
import { isNativeApp, openPdfBlob } from '@/lib/native';
import type { Advance, Balance, Contract, Leave, MonthSummary, Overtime, PayMethod } from '@/lib/rh';

export const PORTAL_TOKEN = 'portalToken';
export const portalToken = () => localStorage.getItem(PORTAL_TOKEN);

async function pFetch(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers as HeadersInit | undefined);
  const t = portalToken();
  if (t) headers.set('Authorization', `Bearer ${t}`);
  const r = await fetch(`${API_BASE}/api/portail${path}`, { ...init, headers });
  if (r.status === 401 && path !== '/login') {
    localStorage.removeItem(PORTAL_TOKEN);
    // Application des employés (/equipe) ou ancien portail (/portail)
    const login = window.location.pathname.startsWith('/equipe') ? '/equipe/connexion' : '/portail/connexion';
    if (!window.location.pathname.startsWith(login)) window.location.href = login;
  }
  return r;
}

export async function pGet<T>(path: string): Promise<T> {
  const r = await pFetch(path);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return (j.data ?? j) as T;
}

export async function pSend<T>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const r = await pFetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return (j.data ?? j) as T;
}

export async function pPdf(path: string, filename: string, download = false) {
  const r = await pFetch(path);
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || 'PDF indisponible');
  }
  const blob = await r.blob();
  if (download && !isNativeApp()) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  await openPdfBlob(blob, filename);
}

// Photo d'un justificatif (redimensionnée côté navigateur avant l'envoi)
export async function uploadPhoto(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 1600;
      const k = Math.min(1, max / Math.max(img.width, img.height));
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
  const r = await pSend<{ url: string }>('POST', '/upload', { image: dataUrl });
  return r.url;
}

export interface PortalMe {
  id: string; matricule: string; first_name: string; last_name: string; phone: string; email: string | null;
  position: string | null; department: string | null; company: 'realtech' | 'albouraq'; company_name: string;
  hire_date: string; address: string | null; emergency_name: string | null; emergency_phone: string | null;
  pay_method: PayMethod; pay_account: string | null;
  today: { day: string; workday: boolean; clock_in: string | null; clock_out: string | null; late_minutes: number; on_leave: string | null };
  hours: { start: string; end: string; tolerance: number; break_minutes: number };
  month: MonthSummary; balance: Balance; pending: number;
  contract: Pick<Contract, 'id' | 'reference' | 'contract_type' | 'position' | 'start_date' | 'end_date' | 'trial_end' | 'status' | 'base_salary' | 'weekly_hours' | 'allowances'> | null;
  advance: { amount: string; repaid: string; monthly: string; months: number; kind: string } | null;
  advance_max: number;
  last_payslip: { id: string; number: string; net: string; period: string; paid_at: string | null } | null;
  pay_day: number;
}
export interface StaffRequest {
  id: string; kind: 'order_cancel' | 'product_delete' | 'inventory'; entity_id: string; reason_code: string | null; reason: string | null;
  payload: { client?: string; total?: number; name?: string }; status: 'EN_ATTENTE' | 'VALIDEE' | 'REFUSEE' | 'ANNULEE'; decision_note: string | null; created_at: string;
}
export interface PortalRequests { leaves: Leave[]; overtime: Overtime[]; advances: Advance[]; staff?: StaffRequest[] }
export interface PortalSlip { id: string; number: string; gross: string; deductions: string; net: string; paid_at: string | null; sent_at: string | null; period: string; run_status: string }
export interface ToJustify { day: string; type: 'ABSENCE' | 'RETARD'; clock_in?: string; late_minutes?: number; deduction: string }
