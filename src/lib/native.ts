// ─────────────────────────────────────────────────────────────────────────────
// Pont vers l'application Android (Capacitor). Le site est chargé tel quel dans
// l'application : les plugins natifs sont exposés par window.Capacitor, sans
// dépendance côté web. Hors application, chaque fonction retombe sur le web.
// ─────────────────────────────────────────────────────────────────────────────
import { apiFetch } from './api';

type Listener = { remove: () => Promise<void> };
type CapPlugins = {
  PushNotifications?: {
    checkPermissions: () => Promise<{ receive: string }>;
    requestPermissions: () => Promise<{ receive: string }>;
    register: () => Promise<void>;
    createChannel?: (c: { id: string; name: string; importance: number; sound?: string }) => Promise<void>;
    addListener: (ev: string, cb: (x: unknown) => void) => Promise<Listener>;
    removeAllListeners: () => Promise<void>;
  };
  Filesystem?: {
    writeFile: (o: { path: string; data: string; directory: string }) => Promise<{ uri: string }>;
  };
  Share?: { share: (o: { title?: string; url?: string; dialogTitle?: string }) => Promise<void> };
  Device?: { getInfo: () => Promise<{ model?: string; manufacturer?: string }> };
  App?: {
    addListener: (ev: 'backButton', cb: (e: { canGoBack: boolean }) => void) => Promise<Listener>;
    exitApp: () => Promise<void>;
  };
  PatronConfig?: { info: () => Promise<{ pushReady: boolean }> };
  // Empreinte digitale (plugin capacitor-native-biometric, présent dans l'application des employés)
  NativeBiometric?: {
    isAvailable: () => Promise<{ isAvailable: boolean }>;
    verifyIdentity: (o: { reason?: string; title?: string; subtitle?: string; negativeButtonText?: string }) => Promise<void>;
  };
  StatusBar?: { setStyle: (o: { style: 'LIGHT' | 'DARK' | 'DEFAULT' }) => Promise<void>; setBackgroundColor: (o: { color: string }) => Promise<void> };
};
type Cap = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: CapPlugins };

const cap = (): Cap | undefined => (typeof window !== 'undefined' ? (window as unknown as { Capacitor?: Cap }).Capacitor : undefined);
export const isNativeApp = () => !!cap()?.isNativePlatform?.();
const plugins = (): CapPlugins => cap()?.Plugins || {};

// Barre d'état du téléphone : fond blanc, icônes sombres (en-tête blanc de l'app)
export function setupStatusBar() {
  const { StatusBar } = plugins();
  if (!isNativeApp() || !StatusBar) return;
  Promise.resolve().then(() => StatusBar.setStyle({ style: 'LIGHT' })).catch(() => {});
  Promise.resolve().then(() => StatusBar.setBackgroundColor({ color: '#FFFFFF' })).catch(() => {});
}

/**
 * Bouton retour d'Android : ferme d'abord une fenêtre ouverte (Encaisser,
 * Relancer…), sinon revient à l'écran précédent ; quitte depuis l'accueil.
 */
let backInstalled = false;
export function setupBackButton() {
  const { App } = plugins();
  if (!isNativeApp() || !App || backInstalled) return;
  backInstalled = true;
  // Selon la version de Capacitor, addListener renvoie une promesse ou directement le listener :
  // Promise.resolve évite qu'un « .catch » sur un objet sans promesse fasse planter toute la page
  Promise.resolve().then(() => App.addListener('backButton', ({ canGoBack }) => {
    if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    if (canGoBack && !['/patron', '/equipe'].includes(window.location.pathname.replace(/\/$/, ''))) window.history.back();
    else App.exitApp();
  })).catch(() => {});
}

/**
 * Mise à jour du site dans l'application : le WebView d'Android peut garder
 * l'ancienne page en cache après un déploiement. On compare le script chargé
 * avec celui que sert le serveur ; s'il a changé, on recharge avec une adresse
 * nouvelle (?v=…), qui contourne le cache. Au démarrage et au retour dans l'app.
 */
let updateInstalled = false;
export function setupAutoUpdate() {
  if (!isNativeApp() || updateInstalled) return;
  updateInstalled = true;
  const current = () => document.querySelector<HTMLScriptElement>('script[src*="/assets/index-"]')?.src.match(/index-[\w-]+\.js/)?.[0];
  const check = async () => {
    const mine = current();
    if (!mine) return; // serveur de développement : rien à comparer
    try {
      const html = await (await fetch(`/index.html?t=${Date.now()}`, { cache: 'no-store' })).text();
      const latest = html.match(/index-[\w-]+\.js/)?.[0];
      if (!latest || latest === mine || sessionStorage.getItem('reloadedFor') === latest) return;
      sessionStorage.setItem('reloadedFor', latest);
      window.location.replace(`${window.location.pathname}?v=${latest.slice(6, -3)}${window.location.hash}`);
    } catch { /* hors ligne : on garde la version actuelle */ }
  };
  check();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
}

/**
 * Clavier : quand il s'ouvre dans l'application, la page rétrécit ; on ramène
 * alors le champ en cours de saisie au milieu de l'écran pour qu'il reste visible.
 */
let keyboardInstalled = false;
export function setupKeyboardScroll() {
  if (!isNativeApp() || keyboardInstalled) return;
  keyboardInstalled = true;
  let lastHeight = window.innerHeight;
  window.addEventListener('resize', () => {
    const shrunk = window.innerHeight < lastHeight;
    lastHeight = window.innerHeight;
    const el = document.activeElement as HTMLElement | null;
    if (!shrunk || !el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  });
}

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/**
 * Ouvre un PDF : dans l'application, il est enregistré puis proposé au partage
 * (lecteur PDF, WhatsApp, e-mail…) ; sur le web, il s'ouvre dans un onglet.
 */
export async function openPdfBlob(blob: Blob, filename = 'document.pdf') {
  const { Filesystem, Share } = plugins();
  if (isNativeApp() && Filesystem && Share) {
    const safe = filename.replace(/[^\w.-]+/g, '_');
    const { uri } = await Filesystem.writeFile({ path: safe, data: await blobToBase64(blob), directory: 'CACHE' });
    await Share.share({ title: safe, url: uri, dialogTitle: 'Ouvrir ou envoyer le PDF' });
    return;
  }
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank');
  if (!w) {
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ─── Notifications push ──────────────────────────────────────────────────────
const TOKEN_KEY = 'pushToken';
export const currentPushToken = () => localStorage.getItem(TOKEN_KEY);

/**
 * Demande l'autorisation, récupère le jeton Firebase et l'enregistre côté
 * serveur. `onOpen` reçoit les données d'une notification touchée.
 */
export async function setupPush(onOpen?: (data: Record<string, string>) => void): Promise<'ok' | 'denied' | 'unavailable' | 'not_configured'> {
  const { PushNotifications, Device } = plugins();
  if (!isNativeApp() || !PushNotifications) return 'unavailable';
  // Sans google-services.json dans l'APK, l'enregistrement fait planter
  // l'application : on ne tente rien.
  if (!(await isPushReady())) return 'not_configured';
  let perm = await PushNotifications.checkPermissions();
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PushNotifications.requestPermissions();
  if (perm.receive !== 'granted') return 'denied';

  await PushNotifications.removeAllListeners();
  await PushNotifications.createChannel?.({ id: 'activite', name: 'Activité de la plateforme', importance: 4, sound: 'default' }).catch(() => {});
  await PushNotifications.addListener('registration', async (t) => {
    const token = (t as { value: string }).value;
    localStorage.setItem(TOKEN_KEY, token);
    const info = await Device?.getInfo().catch(() => null);
    await apiFetch('/api/admin/mobile/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, platform: 'android', device_name: [info?.manufacturer, info?.model].filter(Boolean).join(' ') || null }),
    }).catch(() => {});
  });
  await PushNotifications.addListener('registrationError', (e) => console.warn('[Push] Enregistrement impossible', e));
  if (onOpen) {
    await PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
      onOpen(((a as { notification?: { data?: Record<string, string> } }).notification?.data) || {});
    });
  }
  await PushNotifications.register();
  return 'ok';
}

// L'APK a-t-il été compilé avec Firebase ? (plugin natif PatronConfig)
export async function isPushReady() {
  const cfg = plugins().PatronConfig;
  if (!cfg) return false;
  try {
    return !!(await cfg.info()).pushReady;
  } catch {
    return false;
  }
}

// À la déconnexion : le téléphone ne reçoit plus rien pour ce compte
export async function forgetPushDevice() {
  const token = currentPushToken();
  if (!token) return;
  await apiFetch('/api/admin/mobile/devices', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  }).catch(() => {});
  localStorage.removeItem(TOKEN_KEY);
}

// ─── Empreinte digitale ──────────────────────────────────────────────────────
export async function biometricAvailable(): Promise<boolean> {
  const { NativeBiometric } = plugins();
  if (!isNativeApp() || !NativeBiometric) return false;
  try { return (await NativeBiometric.isAvailable()).isAvailable; } catch { return false; }
}

/** Demande l'empreinte ; renvoie true si elle est reconnue. */
export async function verifyBiometric(reason: string): Promise<boolean> {
  const { NativeBiometric } = plugins();
  if (!NativeBiometric) return false;
  try {
    await NativeBiometric.verifyIdentity({ reason, title: 'RealTech', subtitle: reason, negativeButtonText: 'Utiliser mon code' });
    return true;
  } catch { return false; }
}
