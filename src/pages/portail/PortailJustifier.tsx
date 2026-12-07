import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { FileWarning, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { dateFr, errMsg } from '@/lib/immo';
import { REQ_STATUS, hhmm, type Leave } from '@/lib/rh';
import { pGet, pSend, type PortalRequests, type ToJustify } from '@/lib/portail';
import { StatusPill } from '@/components/rh/RhUi';
import { PCard, PTitle, usePortal } from './PortailLayout';
import { Attach } from './PortailConges';

const REASONS = ['Maladie', 'Événement familial', 'Transport', 'Autre'];

export default function PortailJustifier() {
  const { reload } = usePortal();
  const [items, setItems] = useState<ToJustify[] | null>(null);
  const [past, setPast] = useState<Leave[]>([]);
  const [sel, setSel] = useState<ToJustify | null>(null);
  const [cause, setCause] = useState('Maladie');
  const [text, setText] = useState('');
  const [doc, setDoc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    pGet<ToJustify[]>('/to-justify').then(setItems).catch((e) => toast.error(errMsg(e)));
    pGet<PortalRequests>('/requests').then((r) => setPast(r.leaves.filter((l) => l.kind === 'JUSTIFICATION'))).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const submit = async () => {
    if (!sel) return;
    setBusy(true);
    try {
      await pSend('POST', '/leaves', { kind: 'JUSTIFICATION', justify_type: sel.type, start_date: sel.day, end_date: sel.day, reason: `${cause} : ${text}`.trim(), doc_url: doc });
      toast.success('Justification envoyée');
      setSel(null); setText(''); setDoc(null);
      load(); reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PTitle icon={FileWarning} title="Justifier une absence" subtitle="Absences et retards sans justificatif" />
      <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <b>Justifiez avant la clôture de la paie du mois.</b> Passé ce délai, la retenue s'applique selon les règles de l'entreprise.
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <PCard>
          <h2 className="mb-2 font-semibold">À justifier {items ? `· ${items.length}` : ''}</h2>
          {!items && <Loader2 className="mx-auto my-6 h-5 w-5 animate-spin text-gray-400" />}
          {items?.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Rien à justifier : tout est en ordre 👍</p>}
          <div className="space-y-2">
            {items?.map((i) => (
              <button key={`${i.day}-${i.type}`} onClick={() => setSel(i)}
                className={cn('w-full rounded-xl border p-3 text-left', sel?.day === i.day && sel.type === i.type ? 'border-blue-600 bg-blue-50' : 'hover:bg-gray-50')}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold first-letter:uppercase">{dateFr(i.day, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">Non justifiée</span>
                </div>
                <p className="text-sm text-gray-600">{i.type === 'ABSENCE' ? 'Absence · journée entière' : `Retard · arrivée à ${hhmm(i.clock_in)} (${i.late_minutes} min)`}</p>
                <p className="text-xs text-gray-500">Retenue prévue : {i.deduction}</p>
              </button>
            ))}
          </div>
        </PCard>

        {sel ? (
          <PCard>
            <h2 className="font-semibold first-letter:uppercase">{dateFr(sel.day, { weekday: 'long', day: 'numeric', month: 'long' })} · {sel.type === 'ABSENCE' ? 'Absence' : 'Retard'}</h2>
            <p className="mb-2 mt-4 text-sm font-medium">Raison</p>
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button key={r} onClick={() => setCause(r)} className={cn('rounded-full border px-3 py-1.5 text-sm', cause === r ? 'border-blue-600 bg-blue-600 text-white' : 'bg-white')}>{r}</button>
              ))}
            </div>
            <p className="mb-1.5 mt-4 text-sm font-medium">Explication</p>
            <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Fièvre, consultation au centre de santé…" />
            <div className="mt-4"><Attach url={doc} onChange={setDoc} /></div>
            <div className="mt-4 flex gap-2">
              <Button variant="ghost" onClick={() => setSel(null)}>Annuler</Button>
              <Button disabled={busy || !text.trim()} onClick={submit}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Envoyer la justification</Button>
            </div>
          </PCard>
        ) : (
          <PCard>
            <h2 className="mb-2 font-semibold">Justifications envoyées</h2>
            <div className="divide-y">
              {past.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <p className="font-medium">{l.justify_type === 'RETARD' ? 'Retard' : 'Absence'} du {dateFr(l.start_date)}</p>
                    <p className="text-xs text-gray-500">{l.reason}{l.decision_note ? ` — ${l.decision_note}` : ''}</p>
                  </div>
                  <StatusPill map={REQ_STATUS} value={l.status} />
                </div>
              ))}
              {past.length === 0 && <p className="py-4 text-sm text-gray-500">Aucune pour le moment. Choisissez un jour à gauche pour le justifier.</p>}
            </div>
          </PCard>
        )}
      </div>
    </div>
  );
}
