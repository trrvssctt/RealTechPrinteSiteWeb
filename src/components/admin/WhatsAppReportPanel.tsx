// Admin › WhatsApp : connexion de la session WhatsApp (QR code) et rapport « Point du jour » de 22 h
import { useCallback, useEffect, useState } from 'react';
import { FileDown, Loader2, LogOut, QrCode, Send, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

interface WaStatus { status: 'disconnected' | 'connecting' | 'qr' | 'connected'; qr: string | null; me: string | null; lastError: string | null; hasSession: boolean }

const STATUS_UI: Record<WaStatus['status'], { label: string; className: string }> = {
  connected: { label: 'Connecté', className: 'bg-emerald-100 text-emerald-700' },
  qr: { label: 'En attente du scan', className: 'bg-amber-100 text-amber-800' },
  connecting: { label: 'Connexion…', className: 'bg-blue-100 text-blue-700' },
  disconnected: { label: 'Déconnecté', className: 'bg-gray-100 text-gray-600' },
};

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await apiFetch(path, init);
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(body.error || `Erreur ${resp.status}`);
  return body.data as T;
}

const todayDakar = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dakar' }).format(new Date());

export default function WhatsAppReportPanel() {
  const [wa, setWa] = useState<WaStatus | null>(null);
  const [settings, setSettings] = useState({ enabled: true, recipient: '' });
  const [date, setDate] = useState(todayDakar());
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(() => call<WaStatus>('/api/admin/whatsapp/status').then(setWa).catch(() => {}), []);
  useEffect(() => {
    refresh();
    call<{ enabled: boolean; recipient: string }>('/api/admin/whatsapp/report-settings').then(setSettings).catch(() => {});
  }, [refresh]);
  // Rafraîchissement rapide pendant l'appairage (le QR change toutes les ~20 s)
  useEffect(() => {
    const fast = wa?.status === 'qr' || wa?.status === 'connecting';
    const id = setInterval(() => { if (!document.hidden) refresh(); }, fast ? 3000 : 30000);
    return () => clearInterval(id);
  }, [wa?.status, refresh]);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const connect = () => run('connect', () => call('/api/admin/whatsapp/connect', { method: 'POST' }));
  const logout = () => {
    if (!window.confirm('Délier ce téléphone ? Le rapport de 22 h ne partira plus tant qu\'un admin n\'aura pas rescanné le QR code.')) return;
    run('logout', () => call('/api/admin/whatsapp/logout', { method: 'POST' }), 'WhatsApp délié');
  };
  const saveSettings = () => run('settings', async () => setSettings(await call('/api/admin/whatsapp/report-settings', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings),
  })), 'Réglages enregistrés');
  const sendNow = () => run('send', () => call('/api/admin/whatsapp/report/send', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date }),
  }), `Rapport envoyé à ${settings.recipient}`);
  const preview = () => run('preview', async () => {
    const resp = await apiFetch(`/api/admin/whatsapp/report.pdf?date=${date}`);
    if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).error || 'Aperçu impossible');
    const url = URL.createObjectURL(await resp.blob());
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });

  const ui = STATUS_UI[wa?.status || 'disconnected'];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg flex items-center gap-2"><Smartphone className="h-5 w-5 text-emerald-600" />Rapport « Point du jour » sur WhatsApp</CardTitle>
        <p className="text-sm text-muted-foreground">
          Chaque soir à 22 h (Dakar), le point de la journée en PDF (ventes, encaissements, dépenses, recouvrement, stock, travail des employés) est envoyé sur WhatsApp.
        </p>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        {/* Connexion */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold">Téléphone expéditeur</p>
              <p className="text-sm text-muted-foreground">{wa?.status === 'connected' && wa.me ? `+${wa.me}` : 'Aucun téléphone lié'}</p>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${ui.className}`}>{ui.label}</span>
          </div>

          {wa?.status === 'qr' && wa.qr && (
            <div className="flex flex-col items-center gap-3 rounded-lg border bg-white p-4">
              <img src={wa.qr} alt="QR code WhatsApp" className="h-56 w-56" />
              <ol className="text-sm text-muted-foreground list-decimal pl-5 space-y-0.5">
                <li>Ouvrez WhatsApp sur le téléphone qui enverra les rapports</li>
                <li>Menu ⋮ ou Réglages › <b>Appareils connectés</b> › <b>Connecter un appareil</b></li>
                <li>Scannez ce QR code (il se renouvelle tout seul)</li>
              </ol>
            </div>
          )}
          {wa?.status === 'connecting' && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Connexion à WhatsApp…</p>
          )}
          {wa?.lastError && wa.status !== 'connected' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{wa.lastError}</p>}

          <div className="flex flex-wrap gap-2">
            {(wa?.status === 'disconnected' || !wa) && (
              <Button onClick={connect} disabled={busy === 'connect'}>
                {busy === 'connect' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <QrCode className="h-4 w-4 mr-1.5" />}
                {wa?.hasSession ? 'Reconnecter' : 'Connecter WhatsApp (QR code)'}
              </Button>
            )}
            {(wa?.status === 'connected' || wa?.hasSession || wa?.status === 'qr') && (
              <Button variant="outline" className="text-red-600" onClick={logout} disabled={busy === 'logout'}>
                <LogOut className="h-4 w-4 mr-1.5" />{wa?.status === 'qr' ? 'Annuler' : 'Délier ce téléphone'}
              </Button>
            )}
          </div>
        </div>

        {/* Rapport */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 p-3">
            <div>
              <Label htmlFor="rep-on" className="font-semibold">Envoi automatique à 22 h</Label>
              <p className="text-xs text-muted-foreground">Sans WhatsApp connecté, l'ancien rapport Excel part via n8n.</p>
            </div>
            <Switch id="rep-on" checked={settings.enabled} onCheckedChange={(c) => setSettings({ ...settings, enabled: c })} />
          </div>
          <div className="flex gap-2 items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="rep-to">Numéro destinataire</Label>
              <Input id="rep-to" value={settings.recipient} placeholder="+221 77 422 03 20" onChange={(e) => setSettings({ ...settings, recipient: e.target.value })} />
            </div>
            <Button variant="outline" onClick={saveSettings} disabled={busy === 'settings'}>Enregistrer</Button>
          </div>
          <div className="flex flex-wrap gap-2 items-end border-t pt-4">
            <div className="space-y-1.5">
              <Label htmlFor="rep-date">Journée</Label>
              <Input id="rep-date" type="date" value={date} max={todayDakar()} onChange={(e) => setDate(e.target.value)} className="w-44" />
            </div>
            <Button variant="outline" onClick={preview} disabled={busy === 'preview'}>
              {busy === 'preview' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <FileDown className="h-4 w-4 mr-1.5" />}Aperçu PDF
            </Button>
            <Button onClick={sendNow} disabled={busy === 'send' || wa?.status !== 'connected'}>
              {busy === 'send' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Send className="h-4 w-4 mr-1.5" />}Envoyer maintenant
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
