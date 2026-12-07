import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CalendarDays, Loader2, Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { dateFr, errMsg } from '@/lib/immo';
import { LEAVE_KINDS, REQ_STATUS, todayDakar, type Leave, type LeaveKind } from '@/lib/rh';
import { pGet, pSend, uploadPhoto, type PortalRequests } from '@/lib/portail';
import { Field, NativeSelect, StatusPill } from '@/components/rh/RhUi';
import { PCard, PTitle, usePortal } from './PortailLayout';

const KINDS: LeaveKind[] = ['ANNUEL', 'PERMISSION', 'MALADIE', 'MATERNITE', 'SANS_SOLDE'];

// Jours ouvrés (lundi → vendredi) : estimation affichée avant l'envoi
const workdays = (a: string, b: string) => {
  let n = 0;
  for (let d = new Date(`${a}T12:00:00Z`); d <= new Date(`${b}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() % 6 !== 0) n++;
  return n;
};

export function Attach({ url, onChange }: { url: string | null; onChange: (u: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  if (url) {
    return (
      <div className="flex items-center gap-2 rounded-xl border bg-emerald-50 p-3 text-sm text-emerald-800">
        <Paperclip className="h-4 w-4" /><a href={url} target="_blank" rel="noreferrer" className="flex-1 underline">Pièce jointe ajoutée</a>
        <button type="button" onClick={() => onChange(null)} aria-label="Retirer"><X className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed p-3 text-sm text-gray-600 hover:bg-gray-50">
      {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
      <span><b className="text-gray-800">Ajouter un justificatif</b><br /><span className="text-xs">Photo du document, 5 Mo au maximum</span></span>
      <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busy} onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        setBusy(true);
        try { onChange(await uploadPhoto(f)); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); e.target.value = ''; }
      }} />
    </label>
  );
}

export function leaveTitle(l: Leave) {
  return l.kind === 'JUSTIFICATION' ? `Justification ${l.justify_type === 'RETARD' ? 'de retard' : "d'absence"}` : LEAVE_KINDS[l.kind];
}

export default function PortailConges() {
  const { me, reload } = usePortal();
  const today = todayDakar();
  const [list, setList] = useState<Leave[] | null>(null);
  const [filter, setFilter] = useState<'' | 'EN_ATTENTE' | 'VALIDEE'>('');
  const [kind, setKind] = useState<LeaveKind>('ANNUEL');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [half, setHalf] = useState(false);
  const [reason, setReason] = useState('');
  const [doc, setDoc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(() => {
    pGet<PortalRequests>('/requests').then((r) => setList(r.leaves.filter((l) => l.kind !== 'JUSTIFICATION'))).catch((e) => toast.error(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  const days = to >= from ? (half ? 0.5 : workdays(from, to)) : 0;
  const after = me.balance.remaining - me.balance.pending - days;
  const next = (list || []).filter((l) => ['EN_ATTENTE', 'VALIDEE'].includes(l.status) && l.end_date >= today).sort((a, b) => a.start_date.localeCompare(b.start_date))[0];

  const submit = async () => {
    setBusy(true);
    try {
      await pSend('POST', '/leaves', { kind, start_date: from, end_date: half ? from : to, half_day: half, reason, doc_url: doc });
      toast.success('Demande envoyée à la direction');
      setReason(''); setDoc(null); setFormOpen(false);
      load(); reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    try { await pSend('POST', `/requests/leave/${id}/cancel`); toast.success('Demande annulée'); load(); reload(); } catch (e) { toast.error(errMsg(e)); }
  };

  const shown = (list || []).filter((l) => !filter || l.status === filter);
  return (
    <div>
      <PTitle icon={CalendarDays} title="Mes congés" subtitle="Solde, demandes et historique" action={<Button onClick={() => setFormOpen((o) => !o)}>Nouvelle demande</Button>} />

      {next && (
        <div className={cn('mb-5 rounded-2xl border p-4', next.status === 'VALIDEE' ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50')}>
          <p className="font-semibold">Votre prochain congé : {dateFr(next.start_date, { weekday: 'short', day: 'numeric', month: 'short' })} → {dateFr(next.end_date, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
          <p className="text-sm text-gray-600">{next.status === 'VALIDEE' ? 'Validé par la direction' : 'En attente de validation par la direction'}</p>
        </div>
      )}

      <div className="mb-5 grid grid-cols-3 gap-3">
        <PCard className="p-4"><p className="text-xs text-gray-500">Acquis en {today.slice(0, 4)}</p><p className="text-2xl font-bold">{me.balance.acquired} j</p></PCard>
        <PCard className="p-4"><p className="text-xs text-gray-500">Pris</p><p className="text-2xl font-bold">{me.balance.taken} j</p></PCard>
        <PCard className="p-4"><p className="text-xs text-gray-500">Restant</p><p className="text-2xl font-bold text-emerald-700">{me.balance.remaining} j</p></PCard>
      </div>

      {formOpen && (
        <PCard className="mb-5">
          <h2 className="mb-4 font-semibold">Nouvelle demande</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type de congé" className="sm:col-span-2">
              <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as LeaveKind)}>
                {KINDS.map((k) => <option key={k} value={k}>{LEAVE_KINDS[k]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Du"><Input type="date" min={kind === 'MALADIE' ? undefined : today} value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} /></Field>
            <Field label="Au"><Input type="date" min={from} value={half ? from : to} disabled={half} onChange={(e) => setTo(e.target.value)} /></Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={half} onCheckedChange={(v) => setHalf(!!v)} />Demi-journée</label>
            <p className="text-sm text-gray-600 sm:col-span-2">
              {days} jour(s) ouvré(s){kind === 'ANNUEL' && <> · il vous restera <b className={after < 0 ? 'text-red-700' : ''}>{after} jour(s)</b></>}
            </p>
            <Field label={`Motif${kind === 'ANNUEL' ? ' (facultatif)' : ''}`} className="sm:col-span-2"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            {kind !== 'ANNUEL' && <div className="sm:col-span-2"><Attach url={doc} onChange={setDoc} /></div>}
          </div>
          <Button className="mt-4 w-full sm:w-auto" disabled={busy || days <= 0 || (kind === 'ANNUEL' && after < 0) || (kind !== 'ANNUEL' && !reason.trim())} onClick={submit}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Envoyer la demande
          </Button>
        </PCard>
      )}

      <PCard>
        <div className="mb-2 flex flex-wrap gap-2">
          {([['', `Toutes · ${list?.length || 0}`], ['EN_ATTENTE', `En attente · ${(list || []).filter((l) => l.status === 'EN_ATTENTE').length}`], ['VALIDEE', `Validées · ${(list || []).filter((l) => l.status === 'VALIDEE').length}`]] as const).map(([k, l]) => (
            <button key={k || 'all'} onClick={() => setFilter(k)} className={cn('rounded-full border px-3 py-1 text-sm', filter === k ? 'border-blue-600 bg-blue-600 text-white' : 'bg-white text-gray-700')}>{l}</button>
          ))}
        </div>
        <div className="divide-y">
          {shown.map((l) => (
            <div key={l.id} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{leaveTitle(l)}</p>
                <StatusPill map={REQ_STATUS} value={l.status} />
              </div>
              <p className="text-sm text-gray-600">{l.start_date === l.end_date ? dateFr(l.start_date) : `${dateFr(l.start_date, { day: 'numeric', month: 'short' })} → ${dateFr(l.end_date)}`} · {Number(l.days) === 0.5 ? '½ jour' : `${Number(l.days)} jour(s)`}</p>
              {l.status === 'REFUSEE' && l.decision_note && <p className="mt-1 text-sm text-red-700">Motif : {l.decision_note}</p>}
              {l.status === 'EN_ATTENTE' && <button onClick={() => cancel(l.id)} className="mt-1 text-sm font-semibold text-red-700">Annuler la demande</button>}
            </div>
          ))}
          {list && shown.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucune demande.</p>}
        </div>
      </PCard>
    </div>
  );
}
