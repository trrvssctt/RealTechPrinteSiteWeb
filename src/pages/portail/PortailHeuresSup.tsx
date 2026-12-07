import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Timer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { dateFr, errMsg } from '@/lib/immo';
import { REQ_STATUS, hours, todayDakar, type Overtime } from '@/lib/rh';
import { pGet, pSend, type PortalRequests } from '@/lib/portail';
import { Field, StatusPill } from '@/components/rh/RhUi';
import { PCard, PTitle, usePortal } from './PortailLayout';

const mins = (a: string, b: string) => {
  if (!/^\d{2}:\d{2}$/.test(a) || !/^\d{2}:\d{2}$/.test(b)) return 0;
  const [h1, m1] = a.split(':').map(Number);
  const [h2, m2] = b.split(':').map(Number);
  let d = h2 * 60 + m2 - (h1 * 60 + m1);
  if (d <= 0) d += 1440;
  return d;
};

export default function PortailHeuresSup() {
  const { me } = usePortal();
  const [list, setList] = useState<Overtime[] | null>(null);
  const [day, setDay] = useState(todayDakar());
  const [start, setStart] = useState(me.hours.end);
  const [end, setEnd] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    pGet<PortalRequests>('/requests').then((r) => setList(r.overtime)).catch((e) => toast.error(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  const month = todayDakar().slice(0, 7);
  const year = month.slice(0, 4);
  const sum = (f: (o: Overtime) => boolean) => (list || []).filter(f).reduce((t, o) => t + (o.approved_minutes ?? o.minutes), 0);
  const validated = sum((o) => o.status === 'VALIDEE' && o.day.startsWith(month));
  const pending = (list || []).filter((o) => o.status === 'EN_ATTENTE');
  const total = sum((o) => o.status === 'VALIDEE' && o.day.startsWith(year));
  const duration = end ? mins(start, end) : 0;

  const submit = async () => {
    setBusy(true);
    try {
      await pSend('POST', '/overtime', { day, start_time: start, end_time: end, reason });
      toast.success('Demande envoyée');
      setEnd(''); setReason('');
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    try { await pSend('POST', `/requests/overtime/${id}/cancel`); toast.success('Demande annulée'); load(); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <div>
      <PTitle icon={Timer} title="Mes heures supplémentaires" subtitle="Déclarez vos heures sup et suivez leur validation" />
      <div className="mb-5 grid grid-cols-3 gap-3">
        <PCard className="p-4"><p className="text-xs text-gray-500">Validées ce mois</p><p className="text-2xl font-bold text-blue-700">{hours(validated)}</p></PCard>
        <PCard className="p-4"><p className="text-xs text-gray-500">En attente</p><p className="text-2xl font-bold text-amber-700">{hours(pending.reduce((t, o) => t + o.minutes, 0))}</p><p className="text-xs text-gray-500">{pending.length} demande(s)</p></PCard>
        <PCard className="p-4"><p className="text-xs text-gray-500">Total {year}</p><p className="text-2xl font-bold">{hours(total)}</p></PCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <PCard>
          <h2 className="mb-4 font-semibold">Nouvelle demande</h2>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Date" className="col-span-2"><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Field>
            <Field label="Début"><Input type="time" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label="Fin"><Input type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
          </div>
          {duration > 0 && <p className="mt-3 text-sm text-gray-600">Durée : <b>{hours(duration)}</b> · majorée selon les taux de l'entreprise après validation</p>}
          <Field label="Raison" className="mt-4"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Impression urgente pour un client…" /></Field>
          <Button className="mt-4" disabled={busy || !duration || duration > 720 || !reason.trim()} onClick={submit}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Envoyer la demande</Button>
        </PCard>

        <PCard>
          <h2 className="mb-2 font-semibold">Suivi</h2>
          <div className="divide-y">
            {(list || []).map((o) => (
              <div key={o.id} className="py-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold first-letter:uppercase">{dateFr(o.day, { weekday: 'short', day: 'numeric', month: 'short' })} · {hours(o.approved_minutes ?? o.minutes)}</p>
                  <StatusPill map={REQ_STATUS} value={o.status} />
                </div>
                <p className="text-gray-600">{o.start_time.slice(0, 5)} → {o.end_time.slice(0, 5)} · {o.reason}</p>
                {o.approved_minutes != null && o.approved_minutes !== o.minutes && <p className="text-xs text-amber-700">Demandé : {hours(o.minutes)}, retenu : {hours(o.approved_minutes)}</p>}
                {o.decision_note && <p className="text-xs text-red-700">{o.decision_note}</p>}
                {o.status === 'EN_ATTENTE' && <button onClick={() => cancel(o.id)} className="mt-1 text-sm font-semibold text-red-700">Annuler</button>}
              </div>
            ))}
            {list?.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucune heure supplémentaire déclarée.</p>}
          </div>
        </PCard>
      </div>
    </div>
  );
}
