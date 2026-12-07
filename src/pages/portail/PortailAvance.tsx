import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Coins, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import { REQ_STATUS, currentPeriod, monthLabel, shiftPeriod, type Advance } from '@/lib/rh';
import { pGet, pSend, type PortalRequests } from '@/lib/portail';
import { Field, StatusPill } from '@/components/rh/RhUi';
import { PCard, PTitle, usePortal } from './PortailLayout';

export default function PortailAvance() {
  const { me, reload } = usePortal();
  const [list, setList] = useState<Advance[] | null>(null);
  const [amount, setAmount] = useState('');
  const [months, setMonths] = useState(1);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    pGet<PortalRequests>('/requests').then((r) => setList(r.advances)).catch((e) => toast.error(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  const a = Number(amount) || 0;
  const monthly = Math.ceil(a / months);
  const tooMuch = monthly > me.advance_max;
  const open = (list || []).find((x) => ['EN_ATTENTE', 'EN_COURS'].includes(x.status));
  const first = shiftPeriod(currentPeriod(), 1);
  const lastNet = me.last_payslip ? Number(me.last_payslip.net) : null;
  const periods = Array.from({ length: months }, (_, i) => monthLabel(shiftPeriod(first, i)));

  const submit = async () => {
    setBusy(true);
    try {
      await pSend('POST', '/advances', { kind: 'AVANCE', amount: a, months, reason });
      toast.success('Demande envoyée : vous serez prévenu(e) sur WhatsApp');
      setAmount(''); setReason('');
      load(); reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PTitle icon={Coins} title="Demander une avance" subtitle="Remboursée automatiquement sur vos prochaines paies" />

      {!me.contract ? (
        <PCard><p className="text-sm text-gray-600">Aucun contrat actif : une avance n'est pas possible pour le moment.</p></PCard>
      ) : open ? (
        <PCard className="mb-5 border-blue-200 bg-blue-50">
          <p className="font-semibold">{open.status === 'EN_ATTENTE' ? 'Une demande est déjà en attente de décision.' : 'Une avance est en cours de remboursement.'}</p>
          <p className="text-sm text-gray-700">{fcfa(open.amount)} · {fcfa(open.monthly)} retenus par mois · déjà remboursé {fcfa(open.repaid)}</p>
          <p className="mt-1 text-xs text-gray-500">Une nouvelle demande sera possible une fois celle-ci soldée.</p>
        </PCard>
      ) : (
        <div className="mb-5 grid gap-5 lg:grid-cols-2">
          <PCard>
            <h2 className="mb-4 font-semibold">Ma demande</h2>
            <Field label="Montant souhaité (FCFA)" hint={`Retenue mensuelle plafonnée à ${fcfa(me.advance_max)}`}>
              <Input type="number" min="0" step="5000" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <p className="mb-2 mt-4 text-sm font-medium">Rembourser sur</p>
            <div className="flex gap-2">
              {[1, 2, 3].map((n) => (
                <button key={n} onClick={() => setMonths(n)} className={cn('flex-1 rounded-xl border py-2.5 text-sm font-semibold', months === n ? 'border-blue-600 bg-blue-600 text-white' : 'bg-white')}>{n} mois</button>
              ))}
            </div>
            <Field label="Motif" className="mt-4"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <Button className="mt-4 w-full" disabled={busy || a <= 0 || tooMuch || !reason.trim()} onClick={submit}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Envoyer la demande</Button>
          </PCard>
          <PCard>
            <h2 className="mb-3 font-semibold">Aperçu de la retenue</h2>
            <p className="text-sm text-gray-500">Retenue par mois</p>
            <p className={cn('text-3xl font-bold', tooMuch ? 'text-red-700' : 'text-blue-700')}>{fcfa(monthly)}</p>
            {tooMuch && <p className="text-sm text-red-700">Au-delà du plafond : étalez sur plus de mois ou réduisez le montant.</p>}
            <p className="mt-1 text-sm first-letter:uppercase text-gray-600">{a > 0 ? `Sur la paie de ${periods.join(', ')}` : ''}</p>
            {lastNet != null && a > 0 && (
              <div className="mt-4 space-y-1 border-t pt-3 text-sm">
                <div className="flex justify-between"><span className="text-gray-500">Dernier net</span><span className="font-semibold">{fcfa(lastNet)}</span></div>
                <div className="flex justify-between"><span className="text-gray-500">Net estimé pendant le remboursement</span><span className="font-semibold">{fcfa(lastNet - monthly)}</span></div>
              </div>
            )}
            <p className="mt-4 text-xs text-gray-500">La direction reçoit votre demande sur son téléphone. Vous serez prévenu(e) sur WhatsApp dès la décision.</p>
          </PCard>
        </div>
      )}

      <PCard>
        <h2 className="mb-2 font-semibold">Mes avances</h2>
        <div className="divide-y">
          {(list || []).map((x) => (
            <div key={x.id} className="flex items-center justify-between gap-2 py-3 text-sm">
              <div>
                <p className="font-semibold">{fcfa(x.amount)} · {x.months} mois</p>
                <p className="text-xs text-gray-500">Demandée le {dateFr(x.created_at)} · {x.reason}{x.decision_note ? ` — ${x.decision_note}` : ''}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusPill map={REQ_STATUS} value={x.status} />
                {x.status === 'EN_ATTENTE' && (
                  <button className="text-xs font-semibold text-red-700" onClick={async () => {
                    try { await pSend('POST', `/requests/advance/${x.id}/cancel`); toast.success('Demande annulée'); load(); } catch (e) { toast.error(errMsg(e)); }
                  }}>Annuler</button>
                )}
              </div>
            </div>
          ))}
          {list?.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucune avance.</p>}
        </div>
      </PCard>
    </div>
  );
}
