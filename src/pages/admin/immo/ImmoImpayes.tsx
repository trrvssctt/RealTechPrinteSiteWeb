import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Bell, Loader2, Phone, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { dateFr, fcfa, immoGet, immoSend, num, errMsg } from '@/lib/immo';
import { Avatar, Empty, ImmoHeader, Kpi } from '@/components/immo/ImmoUi';
import RelanceDialog from '@/components/immo/RelanceDialog';
import EncaisserDialog from '@/components/immo/EncaisserDialog';

interface Arrear {
  id: string; label: string; due_date: string; amount_due: string; amount_paid: string; remaining: string; days_late: number;
  invoice_number: string | null; lease_id: string; lease_status: string; tenant_id: string; tenant_name: string; tenant_phone: string;
  unit_ref: string; property_name: string; reminders_count: string; last_reminder_at: string | null;
}

const BUCKETS: [string, string, (d: number) => boolean][] = [
  ['ALL', 'Tous', () => true],
  ['0-30', '0–30 j', (d) => d <= 30],
  ['31-60', '31–60 j', (d) => d > 30 && d <= 60],
  ['61-90', '61–90 j', (d) => d > 60 && d <= 90],
  ['90+', '+ 90 j', (d) => d > 90],
];

export default function ImmoImpayes() {
  const [rows, setRows] = useState<Arrear[] | null>(null);
  const [bucket, setBucket] = useState('ALL');
  const [sel, setSel] = useState<string[]>([]);
  const [remind, setRemind] = useState<Arrear | null>(null);
  const [payLease, setPayLease] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const load = useCallback(() => {
    immoGet<Arrear[]>('/arrears').then((r) => { setRows(r); setSel([]); }).catch((e) => { toast.error(errMsg(e)); setRows([]); });
  }, []);
  useEffect(load, [load]);

  const test = BUCKETS.find((b) => b[0] === bucket)![2];
  const shown = useMemo(() => (rows || []).filter((r) => test(Number(r.days_late))), [rows, bucket]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = (rows || []).reduce((s, r) => s + Number(r.remaining), 0);
  const tenants = new Set((rows || []).map((r) => r.tenant_id)).size;
  const weekAgo = Date.now() - 7 * 86400000;
  const recentlyReminded = (rows || []).filter((r) => r.last_reminder_at && Date.parse(r.last_reminder_at) > weekAgo).length;
  const selTotal = (rows || []).filter((r) => sel.includes(r.id)).reduce((s, r) => s + Number(r.remaining), 0);

  const bulk = async () => {
    if (!window.confirm(`Envoyer une relance WhatsApp à ${sel.length} impayé(s) ?`)) return;
    setBulkBusy(true);
    try {
      const r = await immoSend<{ sent: number; failed: number }>('POST', '/reminders/bulk', { installment_ids: sel, attach_invoice: true });
      toast.success(`${r.sent} relance(s) envoyée(s)${r.failed ? `, ${r.failed} échec(s)` : ''}`);
      load();
    } catch (e: unknown) { toast.error(errMsg(e)); } finally { setBulkBusy(false); }
  };

  return (
    <div>
      <ImmoHeader title="Impayés et relances" subtitle="Échéances dépassées et non réglées, de la plus ancienne à la plus récente" />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Kpi label="Total impayé" value={fcfa(total)} tone="red" sub={`${tenants} locataire(s)`} />
        <Kpi label="Relancés cette semaine" value={recentlyReminded} tone="orange" sub={`sur ${(rows || []).length} échéance(s) en retard`} />
        <Kpi label="Plus ancien retard" value={rows?.length ? `${Math.max(...rows.map((r) => Number(r.days_late)))} j` : '—'} tone="violet" />
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {BUCKETS.map(([k, label, f]) => (
            <button key={k} onClick={() => setBucket(k)} className={cn('rounded-full border px-3 py-1 text-sm', bucket === k ? 'border-blue-600 bg-blue-50 text-blue-700' : 'bg-white text-gray-600')}>
              {label} · {(rows || []).filter((r) => f(Number(r.days_late))).length}
            </button>
          ))}
        </div>
        {sel.length > 0 && (
          <div className="flex items-center gap-3 rounded-xl border bg-white px-3 py-2 shadow-sm">
            <span className="text-sm">{sel.length} sélectionné(s) · <b>{fcfa(selTotal)}</b></span>
            <Button size="sm" onClick={bulk} disabled={bulkBusy}>{bulkBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Relance groupée</Button>
          </div>
        )}
      </div>

      {!rows ? <Skeleton className="h-64 rounded-xl" /> : rows.length === 0 ? (
        <Empty title="Aucun impayé" text="Tous les locataires sont à jour." />
      ) : (
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <Checkbox checked={shown.length > 0 && shown.every((r) => sel.includes(r.id))} onCheckedChange={(v) => setSel(v ? shown.map((r) => r.id) : [])} />
            Tout sélectionner
          </label>
          {shown.map((r) => (
            <div key={r.id} className={cn('flex flex-col gap-3 rounded-xl border bg-white p-4 shadow-sm sm:flex-row sm:items-center', sel.includes(r.id) && 'border-blue-500')}>
              <Checkbox checked={sel.includes(r.id)} onCheckedChange={(v) => setSel(v ? [...sel, r.id] : sel.filter((x) => x !== r.id))} />
              <Avatar name={r.tenant_name} />
              <div className="min-w-0 flex-1">
                <Link to={`/admin/immobilier/baux/${r.lease_id}`} className="font-semibold text-gray-900 hover:underline">{r.tenant_name}</Link>
                <p className="text-sm text-gray-500">Lot {r.unit_ref} · {r.property_name} · {r.label} (dû le {dateFr(r.due_date)})</p>
                <p className="text-xs text-gray-500">
                  {Number(r.reminders_count) === 0 ? 'Jamais relancé' : `Relancé ${r.reminders_count} fois · dernier le ${dateFr(r.last_reminder_at, { day: 'numeric', month: 'short' })}`}
                </p>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold text-red-600 tabular-nums">{num(r.remaining)}</p>
                <p className="text-xs text-red-600">{r.days_late} jours</p>
              </div>
              <div className="flex gap-2">
                <a href={`tel:${r.tenant_phone}`}><Button size="sm" variant="outline"><Phone className="mr-1 h-4 w-4" />Appeler</Button></a>
                <Button size="sm" variant="outline" onClick={() => setRemind(r)}><Bell className="mr-1 h-4 w-4" />Relancer</Button>
                <Button size="sm" onClick={() => setPayLease(r.lease_id)}>Encaisser</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <RelanceDialog installmentId={remind?.id || null} tenantName={remind?.tenant_name} open={!!remind} onOpenChange={(o) => !o && setRemind(null)} onDone={load} />
      <EncaisserDialog leaseId={payLease} open={!!payLease} onOpenChange={(o) => !o && setPayLease(null)} onDone={load} />
    </div>
  );
}
