import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { immoGet, immoSend, errMsg } from '@/lib/immo';
import { ImmoHeader, Pill } from '@/components/immo/ImmoUi';
import { Field } from './ImmoBiens';

type Company = Record<'name' | 'slogan' | 'activities' | 'address' | 'phones' | 'email' | 'ninea' | 'lessor_name' | 'lessor_id_number' | 'lessor_address' | 'signatory', string>;
type Automation = {
  auto_invoice: boolean; invoice_mode: 'month_end' | 'days_before'; invoice_days_before: number; auto_receipt: boolean;
  auto_reminders: boolean; reminder_days: number[]; send_hour: number;
};

export default function ImmoParametres() {
  const [company, setCompany] = useState<Company | null>(null);
  const [auto, setAuto] = useState<Automation | null>(null);
  const [days, setDays] = useState('');
  const [wa, setWa] = useState('');
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    immoGet<{ company: Company; automation: Automation; whatsapp: string }>('/settings')
      .then((s) => { setCompany(s.company); setAuto(s.automation); setDays(s.automation.reminder_days.join(', ')); setWa(s.whatsapp); })
      .catch((e) => toast.error(errMsg(e)));
  }, []);

  const save = async () => {
    if (!company || !auto) return;
    setBusy(true);
    try {
      const r = await immoSend<{ automation: Automation }>('PUT', '/settings', { company, automation: { ...auto, reminder_days: days } });
      setAuto(r.automation); setDays(r.automation.reminder_days.join(', '));
      toast.success('Paramètres enregistrés');
    } catch (e: unknown) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const runNow = async () => {
    setRunning(true);
    try {
      const r = await immoSend<{ invoices?: { sent: number; failed: number }; reminders?: { sent: number } }>('POST', '/automation/run');
      toast.success(`Envois lancés : ${r.invoices?.sent ?? 0} facture(s), ${r.reminders?.sent ?? 0} relance(s)${r.invoices?.failed ? `, ${r.invoices.failed} échec(s)` : ''}`);
    } catch (e: unknown) { toast.error(errMsg(e)); } finally { setRunning(false); }
  };

  if (!company || !auto) return <div><ImmoHeader title="Paramètres" /><Skeleton className="h-96 rounded-xl" /></div>;
  const setC = (k: keyof Company, v: string) => setCompany({ ...company, [k]: v });

  return (
    <div>
      <ImmoHeader title="Paramètres" subtitle="En-tête des documents et envois automatiques aux locataires"
        actions={<Button onClick={save} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer</Button>} />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-gray-900">Envois automatiques WhatsApp</h2>
            {wa === 'connected' ? <Pill tone="green">WhatsApp connecté</Pill> : <Link to="/admin/whatsapp-notifs"><Pill tone="orange">WhatsApp non connecté</Pill></Link>}
          </div>

          <Toggle checked={auto.auto_invoice} onChange={(v) => setAuto({ ...auto, auto_invoice: v })}
            title="Envoyer les factures de loyer" text="Chaque facture part toute seule sur le WhatsApp du locataire." />
          {auto.auto_invoice && (
            <div className="ml-12 grid gap-3 sm:grid-cols-2">
              <Field label="Quand ?">
                <Select value={auto.invoice_mode} onValueChange={(v) => setAuto({ ...auto, invoice_mode: v as Automation['invoice_mode'] })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="month_end">À la fin du mois précédant l'échéance</SelectItem>
                    <SelectItem value="days_before">Quelques jours avant l'échéance</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {auto.invoice_mode === 'days_before' && (
                <Field label="Nombre de jours avant"><Input inputMode="numeric" value={auto.invoice_days_before} onChange={(e) => setAuto({ ...auto, invoice_days_before: Number(e.target.value.replace(/\D/g, '')) })} /></Field>
              )}
            </div>
          )}
          <Toggle checked={auto.auto_receipt} onChange={(v) => setAuto({ ...auto, auto_receipt: v })}
            title="Envoyer le reçu tamponné après chaque encaissement" text="Dès qu'un paiement est enregistré (web ou mobile)." />
          <Toggle checked={auto.auto_reminders} onChange={(v) => setAuto({ ...auto, auto_reminders: v })}
            title="Relancer automatiquement les impayés" text="Message courtois envoyé après la date d'échéance." />
          {auto.auto_reminders && (
            <div className="ml-12">
              <Field label="Jours de retard déclenchant une relance (séparés par des virgules)"><Input value={days} onChange={(e) => setDays(e.target.value)} placeholder="3, 10, 20" /></Field>
            </div>
          )}
          <Field label="Heure des envois (heure de Dakar)">
            <Select value={String(auto.send_hour)} onValueChange={(v) => setAuto({ ...auto, send_hour: Number(v) })}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>{Array.from({ length: 14 }, (_, i) => i + 7).map((h) => <SelectItem key={h} value={String(h)}>À partir de {h} h</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600">
            Les envois sont vérifiés toutes les heures. Si WhatsApp est déconnecté, rien n'est perdu : les factures et reçus partent au retour de la connexion.
          </div>
          <Button variant="outline" onClick={runNow} disabled={running}>
            {running ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}Lancer les envois maintenant
          </Button>
        </div>

        <div className="rounded-xl border bg-white p-5 shadow-sm">
          <h2 className="mb-4 font-semibold text-gray-900">En-tête des factures et reçus</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Raison sociale"><Input value={company.name} onChange={(e) => setC('name', e.target.value)} /></Field></div>
            <Field label="Slogan"><Input value={company.slogan} onChange={(e) => setC('slogan', e.target.value)} /></Field>
            <Field label="NINEA"><Input value={company.ninea} onChange={(e) => setC('ninea', e.target.value)} /></Field>
            <div className="sm:col-span-2"><Field label="Activités"><Input value={company.activities} onChange={(e) => setC('activities', e.target.value)} /></Field></div>
            <div className="sm:col-span-2"><Field label="Adresse"><Input value={company.address} onChange={(e) => setC('address', e.target.value)} /></Field></div>
            <Field label="Téléphones"><Input value={company.phones} onChange={(e) => setC('phones', e.target.value)} /></Field>
            <Field label="E-mail"><Input value={company.email} onChange={(e) => setC('email', e.target.value)} /></Field>
            <Field label="Bailleur : nom et prénom"><Input value={company.lessor_name} onChange={(e) => setC('lessor_name', e.target.value)} /></Field>
            <Field label="Bailleur : N° CNI"><Input value={company.lessor_id_number} onChange={(e) => setC('lessor_id_number', e.target.value)} /></Field>
          </div>
          <p className="mt-4 text-xs text-gray-500">
            Cachet : déposez l'image du tampon Al Bouraq dans <code>assets/cachet_albouraq.png</code> sur le serveur. Sans image, un tampon « PAYÉ » est dessiné automatiquement sur les reçus.
          </p>
        </div>
      </div>
    </div>
  );
}

function Toggle({ checked, onChange, title, text }: { checked: boolean; onChange: (v: boolean) => void; title: string; text: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <Switch checked={checked} onCheckedChange={onChange} className="mt-0.5" />
      <span><span className="block text-sm font-medium text-gray-900">{title}</span><span className="block text-xs text-gray-500">{text}</span></span>
    </label>
  );
}
