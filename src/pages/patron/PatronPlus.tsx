import { useCallback, useEffect, useState } from 'react';
import { Activity, Bell, FileText, BellRing, Building2, ChevronRight, Coins, ExternalLink, LogOut, Monitor, Package, Receipt, ShoppingCart, Smartphone, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { apiFetch } from '@/lib/api';
import { currentPushToken, forgetPushDevice, isNativeApp, isPushReady, setupPush } from '@/lib/native';
import { mGet, mSend, timeAgo, type Company } from '@/lib/patron';
import { achatsGet, type AchatsSummary } from '@/lib/achats';
import { Card, CardTitle, Muted, PageTitle, usePatron } from './PatronLayout';

type Device = { device_name: string | null; platform: string; prefs: { types?: string[]; companies?: Company[] } | null; last_seen_at: string; disabled_at: string | null; last_error: string | null };
type PushStatus = { configured: boolean; default_types: string[]; devices: Device[] };

// Familles d'événements proposées au réglage (préfixes des types)
const GROUPS: { label: string; types: string[] }[] = [
  { label: 'Nouvelles ventes et commandes', types: ['order.created', 'order.completed'] },
  { label: 'Encaissements', types: ['order.payment'] },
  { label: 'Ventes annulées', types: ['order.cancelled'] },
  { label: 'Factures générées ou annulées', types: ['invoice.issued', 'invoice.cancelled'] },
  { label: 'Produits créés ou supprimés', types: ['product.created', 'product.deleted'] },
  { label: 'Mouvements de stock', types: ['stock.in', 'stock.out'] },
  { label: 'Dépenses', types: ['depense.created', 'expense.created'] },
  { label: 'Demandes des employés (annulations, suppressions, inventaires)', types: ['staff.request'] },
  { label: 'Achats (bons à valider, réceptions, paiements fournisseurs)', types: ['achats.po_to_validate', 'achats.reception', 'achats.payment'] },
  { label: 'Alertes achats (retards de livraison, échéances, ruptures)', types: ['achats.delivery_late', 'achats.payment_due', 'achats.stock_out'] },
  { label: 'Loyers encaissés ou annulés', types: ['immo.payment', 'immo.payment_cancelled'] },
  { label: 'Baux (nouveau, préavis, fin)', types: ['immo.lease_created', 'immo.lease_notice', 'immo.lease_terminated'] },
];

export default function PatronPlus() {
  const { me } = usePatron();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [types, setTypes] = useState<string[]>([]);
  const [companies, setCompanies] = useState<Company[]>(['realtech', 'albouraq']);
  const token = currentPushToken();
  const native = isNativeApp();
  const [appPushReady, setAppPushReady] = useState<boolean | null>(null);
  useEffect(() => { if (native) isPushReady().then(setAppPushReady); }, [native]);
  const [achats, setAchats] = useState<AchatsSummary | null>(null);
  useEffect(() => { achatsGet<AchatsSummary>('/summary').then(setAchats).catch(() => {}); }, []);

  const load = useCallback(() => {
    mGet<{ data: PushStatus }>('/push/status').then((r) => {
      setStatus(r.data);
      // Préférences enregistrées pour ce téléphone (sinon réglage par défaut)
      const mine = r.data.devices.find((d) => !d.disabled_at && d.prefs) || null;
      setTypes(mine?.prefs?.types || r.data.default_types);
      setCompanies(mine?.prefs?.companies || ['realtech', 'albouraq']);
    }).catch((e) => toast.error(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  const savePrefs = async (nextTypes: string[], nextCompanies: Company[]) => {
    setTypes(nextTypes); setCompanies(nextCompanies);
    if (!token) return;
    await mSend('PATCH', '/devices', { token, types: nextTypes, companies: nextCompanies }).catch((e) => toast.error(e.message));
  };

  const toggleGroup = (g: string[], on: boolean) =>
    savePrefs(on ? [...new Set([...types, ...g])] : types.filter((t) => !g.includes(t)), companies);
  const toggleCompany = (c: Company, on: boolean) =>
    savePrefs(types, on ? [...new Set([...companies, c])] : companies.filter((x) => x !== c));

  const enable = async () => {
    const r = await setupPush();
    if (r === 'not_configured') toast.error("Cette version de l'application n'est pas encore reliée à Firebase.");
    else if (r === 'denied') toast.error("Notifications refusées : autorisez-les dans les réglages Android de l'application.");
    else if (r === 'ok') { toast.success('Notifications activées'); setTimeout(load, 1500); }
  };

  const test = async () => {
    try {
      const r = await mSend<{ data: { sent: number } }>('POST', '/push/test');
      toast[r.data.sent ? 'success' : 'error'](r.data.sent ? 'Notification envoyée' : 'Aucun téléphone n\'a reçu la notification');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const logout = async () => {
    await forgetPushDevice();
    await apiFetch('/api/users/logout', { method: 'POST' }).catch(() => {});
    localStorage.removeItem('sessionToken');
    window.location.href = '/admin/sama_page_de_connection?next=/patron';
  };

  const activeDevices = status?.devices.filter((d) => !d.disabled_at) || [];

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title="Plus" />

      <Card>
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#3B82F6] to-[#4F46E5] text-lg font-semibold text-white">
            {(me.name || me.email)[0]?.toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="m-0 truncate font-semibold">{me.name || me.email}</p>
            <Muted>Administrateur · accès complet</Muted>
          </div>
        </div>
      </Card>

      <Card className="gap-0 p-0">
        <Link to="/patron/achats" className="flex items-center gap-3 border-b border-[#F2F4F7] px-4 py-3 text-sm font-semibold text-[#101828] no-underline">
          <Package className="h-4 w-4 text-[#0B57D0]" /><span className="flex-1">Fournisseurs et achats</span>
          {!!achats?.orders.to_validate && <span className="rounded-full bg-[#FEF0C7] px-2 py-0.5 text-xs font-semibold text-[#B54708]">{achats.orders.to_validate} à valider</span>}
          <ChevronRight className="h-4 w-4 text-[#98A2B3]" />
        </Link>
        {([['/patron/factures', FileText, 'Factures et proformas'], ['/patron/ventes', ShoppingCart, 'Ventes et recouvrement'], ['/patron/activite', Activity, 'Toute l\'activité'], ['/patron/rh/paie', Wallet, 'Paie des employés'], ['/patron/rh/avances', Coins, 'Avances et primes'], ['/patron/depenses', Receipt, 'Dépenses des employés'], ['/patron/equipe/journal', Activity, 'Journal de l\'équipe']] as const).map(([to, Icon, label]) => (
          <Link key={to} to={to} className="flex items-center gap-3 border-b border-[#F2F4F7] px-4 py-3 text-sm font-semibold text-[#101828] no-underline last:border-0">
            <Icon className="h-4 w-4 text-[#0B57D0]" /><span className="flex-1">{label}</span><ChevronRight className="h-4 w-4 text-[#98A2B3]" />
          </Link>
        ))}
      </Card>

      <Card>
        <CardTitle icon={Bell} tone="blue" title="Notifications sur ce téléphone" />
        {!native ? (
          <Muted>Les notifications s'activent depuis l'application Android. Sur le web, consultez l'onglet Activité.</Muted>
        ) : appPushReady === false ? (
          <Muted>Cette version de l'application n'est pas encore reliée à Firebase (fichier google-services.json). Le fil Activité fonctionne déjà ; les notifications arriveront avec la prochaine version.</Muted>
        ) : !token ? (
          <button onClick={enable} className="flex items-center justify-center gap-2 rounded-lg bg-[#0B57D0] py-2.5 text-sm font-semibold text-white"><BellRing className="h-4 w-4" /> Activer les notifications</button>
        ) : (
          <>
            {status && !status.configured && (
              <p className="m-0 rounded-lg bg-[#FEF0C7] p-2 text-xs text-[#93370D]">Le serveur n'est pas encore relié à Firebase : les notifications partiront dès qu'il le sera.</p>
            )}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase text-[#98A2B3]">Sociétés</span>
              <Toggle label="RealTech Print" icon={Monitor} on={companies.includes('realtech')} onChange={(v) => toggleCompany('realtech', v)} />
              <Toggle label="Al Bouraq Construction" icon={Building2} on={companies.includes('albouraq')} onChange={(v) => toggleCompany('albouraq', v)} />
              <span className="mt-1 text-xs font-semibold uppercase text-[#98A2B3]">Événements</span>
              {GROUPS.map((g) => (
                <Toggle key={g.label} label={g.label} on={g.types.every((t) => types.includes(t))} onChange={(v) => toggleGroup(g.types, v)} />
              ))}
            </div>
            <button onClick={test} disabled={!status?.configured} className="rounded-lg border border-[#E4E7EC] py-2 text-sm font-semibold text-[#0B57D0] disabled:opacity-50">Envoyer une notification d'essai</button>
          </>
        )}
        {activeDevices.length > 0 && (
          <div className="border-t border-[#F2F4F7] pt-2">
            <span className="text-xs font-semibold uppercase text-[#98A2B3]">Téléphones enregistrés</span>
            {activeDevices.map((d, i) => (
              <div key={i} className="mt-1 flex items-center gap-2 text-sm">
                <Smartphone className="h-4 w-4 text-[#98A2B3]" />
                <span className="flex-1 truncate">{d.device_name || 'Téléphone Android'}</span>
                <Muted>{timeAgo(d.last_seen_at)}</Muted>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* L'administration web est réservée au gestionnaire (super admin) */}
      {me?.web_admin !== false && (
        <Card>
          <a href="/admin" className="flex items-center gap-2 text-sm font-semibold text-[#101828] no-underline">
            <ExternalLink className="h-4 w-4 text-[#5B6472]" /> Ouvrir l'administration complète
          </a>
          <Muted>La saisie (produits, baux, locataires, paramètres) se fait sur l'administration web.</Muted>
        </Card>
      )}

      <button onClick={logout} className="flex items-center justify-center gap-2 rounded-xl border border-[#FECDCA] bg-white py-3 text-sm font-semibold text-[#B42318]">
        <LogOut className="h-4 w-4" /> Déconnexion
      </button>
    </div>
  );
}

function Toggle({ label, on, onChange, icon: Icon }: { label: string; on: boolean; onChange: (v: boolean) => void; icon?: typeof Bell }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      {Icon && <Icon className="h-4 w-4 text-[#5B6472]" />}
      <span className="flex-1">{label}</span>
      <Switch checked={on} onCheckedChange={onChange} />
    </label>
  );
}
