// S6 · Détail d'une dépense et son reçu · S7 · Reçu en plein écran · S8 · Refuser une dépense
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Check, CheckCircle2, Circle, Loader2, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { REJECT_REASONS, sGet, sPost, whenLabel, type ExpenseDetail } from '@/lib/supervision';
import { ExpenseStatus } from '@/pages/equipe/depenses/tiles';
import { Card, usePatron } from '../PatronLayout';
import { TopBar } from '../PatronAchats';
import { F, Spinner } from './ui';

export default function PatronDepense() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { refreshPending } = usePatron();
  const [d, setD] = useState<ExpenseDetail | null>(null);
  const [zoom, setZoom] = useState(false);
  const [reject, setReject] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => sGet<ExpenseDetail>(`/expenses/${id}`).then(setD).catch((e) => { toast.error(errMsg(e)); nav('/patron/depenses', { replace: true }); }), [id, nav]);
  useEffect(() => { load(); }, [load]);

  if (!d) return <><TopBar title="Dépense" back="/patron/depenses" /><Spinner /></>;
  const act = async (path: string, done: string) => {
    setBusy(true);
    try { await sPost(`/expenses/${d.id}/${path}`); toast.success(done); refreshPending(); load(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex items-start justify-between gap-4 py-1.5"><span className="shrink-0 text-[#5B6472]">{k}</span><span className="text-right font-medium">{v}</span></div>
  );

  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Dépense" back="/patron/depenses" />
      {d.receipt_url ? (
        <button onClick={() => setZoom(true)} className="relative overflow-hidden rounded-xl bg-[#475467]">
          <img src={d.receipt_url} alt="Reçu" className="max-h-72 w-full object-contain" />
          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-sm font-semibold text-white"><Search className="h-4 w-4" />Agrandir</span>
        </button>
      ) : (
        <div className="flex flex-col items-center gap-1 rounded-xl border-[1.5px] border-dashed border-[#F04438] bg-[#FEF3F2] py-8 text-[#B42318]">
          <X className="h-8 w-8" /><p className="m-0 font-semibold">Pas de reçu</p>
          {d.no_receipt_reason && <p className="m-0 text-sm">« {d.no_receipt_reason} »</p>}
        </div>
      )}

      <Card className="gap-1">
        <div className="flex items-start justify-between gap-2">
          <div><p className="m-0 text-sm text-[#5B6472]">{d.description}</p><p className="m-0 text-[30px] font-bold leading-tight">{F(d.amount)}</p></div>
          <ExpenseStatus statut={d.statut} />
        </div>
        <div className="mt-1 text-[15px]">
          {row('Employé', d.employee || '—')}
          {row('Catégorie', d.category)}
          {row('Payé avec', d.paid_with === 'perso' ? `Son argent${d.statut === 'valide' ? (d.reimbursed_at ? ' · remboursé' : ' · à rembourser') : ''}` : 'Caisse de la boutique')}
          {row('Saisie', whenLabel(d.created_at))}
          {d.order && row('Liée à', <Link to={`/patron/livraison/${d.order.id}`} className="text-[#0B57D0] no-underline">{d.order.ref}{d.order.client ? ` · ${d.order.client}` : ''}</Link>)}
          {d.statut !== 'en_attente' && d.validated_at && row(d.statut === 'rejete' ? 'Refusée' : 'Validée', `${whenLabel(d.validated_at)}${d.decided_by_name ? ` · ${d.decided_by_name}` : ''}`)}
        </div>
        {d.statut === 'rejete' && d.commentaire_admin && (
          <p className="m-0 mt-1 rounded-lg bg-[#FEF3F2] p-2.5 text-sm text-[#B42318]">« {d.commentaire_admin} »{d.retenue_id ? ' · retenue sur son salaire' : ''}</p>
        )}
      </Card>

      {d.checks.length > 0 && (
        <Card className="gap-2">
          <p className="m-0 text-[17px] font-bold">Vérifications</p>
          {d.checks.map((c) => (
            <p key={c.text} className={cn('m-0 flex items-start gap-2.5 text-[15px]', c.ok === true ? 'text-[#15803D]' : c.ok === false ? 'text-[#B42318]' : 'text-[#B54708]')}>
              {c.ok === true ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /> : c.ok === false ? <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0" />}{c.text}
            </p>
          ))}
        </Card>
      )}
      <p className="m-0 text-sm text-[#5B6472]">Dépenses de {d.first_name} ce mois-ci : {d.month.n} · {F(d.month.total)}</p>

      {d.statut === 'valide' && d.paid_with === 'perso' && !d.reimbursed_at && (
        <button disabled={busy} onClick={() => act('reimburse', 'Remboursement noté')} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#0B57D0] text-[15px] font-semibold text-[#0B57D0]">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}Je l'ai remboursé · {F(d.amount)}
        </button>
      )}

      {d.statut === 'en_attente' && (
        <div className="sticky bottom-[calc(57px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-2 border-t border-[#E4E7EC] bg-white px-4 py-3">
          <div className="grid grid-cols-[1fr_1.4fr] gap-2.5">
            <button onClick={() => setReject(true)} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#F04438] bg-white text-[16px] font-semibold text-[#B42318]"><X className="h-5 w-5" />Refuser</button>
            <button disabled={busy} onClick={() => act('approve', 'Dépense validée')} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#15803D] text-[16px] font-semibold text-white disabled:opacity-60">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}Valider
            </button>
          </div>
        </div>
      )}

      {/* S7 · Reçu en plein écran */}
      {zoom && d.receipt_url && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black" onClick={() => setZoom(false)}>
          <div className="flex items-center justify-between px-4 pb-2 pt-[calc(env(safe-area-inset-top)+12px)] text-white">
            <span className="text-sm">{d.employee} · {F(d.amount)} · {whenLabel(d.created_at)}</span>
            <button aria-label="Fermer" className="p-1"><X className="h-7 w-7" /></button>
          </div>
          <div className="flex-1 overflow-auto"><img src={d.receipt_url} alt="Reçu" className="min-h-full w-full object-contain" style={{ touchAction: 'pinch-zoom' }} /></div>
        </div>
      )}

      <RejectSheet open={reject} onClose={() => setReject(false)} d={d} onDone={() => { setReject(false); refreshPending(); load(); }} />
    </div>
  );
}

// ─── S8 · Refuser une dépense ───────────────────────────────────────────────
function RejectSheet({ open, onClose, d, onDone }: { open: boolean; onClose: () => void; d: ExpenseDetail; onDone: () => void }) {
  const [code, setCode] = useState<string>('');
  const [message, setMessage] = useState('');
  const [retenue, setRetenue] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setCode(d.receipt_url ? '' : 'illisible'); setMessage(''); setRetenue(false); } }, [open, d.receipt_url]);
  const canRetenue = d.paid_with === 'caisse';
  const send = async () => {
    setBusy(true);
    try {
      const r = await sPost<{ retenue: boolean }>(`/expenses/${d.id}/reject`, { code, message: message.trim(), retenue: canRetenue && retenue });
      toast.success(r.retenue ? 'Dépense refusée · retenue sur la prochaine paie' : 'Dépense refusée');
      onDone();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent className="max-h-[92vh]">
        <div className="mx-auto w-full max-w-md overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
          <div className="flex items-start justify-between gap-3 py-3">
            <div><DrawerTitle className="m-0 text-xl font-bold">Refuser la dépense</DrawerTitle><DrawerDescription className="m-0 text-sm text-[#5B6472]">{d.first_name} verra votre motif</DrawerDescription></div>
            <button aria-label="Fermer" onClick={onClose} className="p-1"><X className="h-6 w-6" /></button>
          </div>
          <div className="flex flex-col gap-2.5">
            {REJECT_REASONS.map((r) => (
              <button key={r.id} onClick={() => setCode(r.id)} className={cn('flex items-center gap-3 rounded-xl border bg-white p-3.5 text-left', code === r.id ? 'border-2 border-[#0B57D0] bg-[#F5F8FF]' : 'border-[#E4E7EC]')}>
                <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2', code === r.id ? 'border-[#0B57D0]' : 'border-[#98A2B3]')}>{code === r.id && <span className="h-3 w-3 rounded-full bg-[#0B57D0]" />}</span>
                <span><span className="block font-semibold">{r.label}</span><span className="text-sm text-[#5B6472]">{r.hint}</span></span>
              </button>
            ))}
            <label className="mt-1 text-sm font-semibold text-[#344054]">Message pour {d.first_name}</label>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} placeholder={code === 'autre' ? 'Obligatoire' : 'Facultatif'}
              className="rounded-xl border border-[#D0D5DD] px-3 py-3 text-[16px] outline-none focus:border-[#0B57D0]" />
            <button type="button" role="switch" aria-checked={retenue} disabled={!canRetenue} onClick={() => setRetenue(!retenue)} className="flex items-center gap-3 py-1 text-left disabled:opacity-50">
              <span className="flex-1"><span className="block font-semibold">À retenir sur son salaire</span><span className="text-sm text-[#5B6472]">{canRetenue ? `${F(d.amount)} retenus sur la paie de ce mois` : 'Seulement si payé avec la caisse'}</span></span>
              <span className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors', retenue ? 'bg-[#DC2626]' : 'bg-[#D0D5DD]')}><span className={cn('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', retenue ? 'left-[22px]' : 'left-0.5')} /></span>
            </button>
            {canRetenue && !retenue && <p className="m-0 text-[13px] text-[#5B6472]">Sans retenue, l'argent pris dans la caisse reste à remettre.</p>}
            <div className="mt-1 grid grid-cols-[1fr_2fr] gap-2.5">
              <button onClick={onClose} className="flex h-12 items-center justify-center rounded-xl border-[1.5px] border-[#0B57D0] font-semibold text-[#0B57D0]">Annuler</button>
              <button disabled={!code || (code === 'autre' && message.trim().length < 3) || busy} onClick={send}
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#DC2626] font-semibold text-white disabled:opacity-50">
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <X className="h-5 w-5" />}Refuser la dépense
              </button>
            </div>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
