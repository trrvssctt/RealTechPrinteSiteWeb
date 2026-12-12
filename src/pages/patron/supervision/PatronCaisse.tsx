// S10 · Preuve de livraison · S11 · Caisse d'un employé · S12 · Confirmer une remise d'espèces
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Banknote, Check, ChevronLeft, ChevronRight, Loader2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { sGet, sPost, whenLabel, type DeliveryProof, type EmployeeCash } from '@/lib/supervision';
import { Card } from '../PatronLayout';
import { TopBar } from '../PatronAchats';
import { Avatar, F, Spinner } from './ui';

// ─── S10 · Preuve de livraison ──────────────────────────────────────────────
export function PatronLivraison() {
  const { id = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const [d, setD] = useState<DeliveryProof | null>(null);
  const i = sp.get('i');
  useEffect(() => {
    sGet<DeliveryProof>(`/delivery/${id}${i != null ? `?i=${i}` : ''}`).then(setD).catch((e) => { toast.error(errMsg(e)); nav(-1); });
  }, [id, i, nav]);
  if (!d) return <><TopBar title="Livraison" /><Spinner /></>;
  const e = d.entry;
  const share = () => {
    const text = `${d.ref}${d.client ? ` · ${d.client}` : ''}\n${e ? `Livrée par ${e.by || '—'} le ${whenLabel(e.at)}${e.handed_to ? `, remise à ${e.handed_to}` : ''}\n` : ''}${e?.proof_url ? `Bon signé : ${e.proof_url}\n` : ''}Reste dû : ${F(d.due)}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };
  const row = (k: string, v: React.ReactNode) => <div className="flex items-start justify-between gap-4 py-1.5"><span className="shrink-0 text-[#5B6472]">{k}</span><span className="text-right font-medium">{v}</span></div>;
  const tone = d.delivery_status === 'full' ? 'bg-[#DCFCE7] text-[#15803D]' : d.delivery_status === 'partial' ? 'bg-[#FEF0C7] text-[#B54708]' : 'bg-[#F2F4F7] text-[#344054]';

  return (
    <div className="flex flex-col gap-3">
      <TopBar title={e ? 'Preuve de livraison' : 'Commande'} right={<button aria-label="Partager sur WhatsApp" onClick={share} className="flex h-10 w-10 items-center justify-center text-[#15803D]"><MessageCircle className="h-5 w-5" /></button>} />
      {e?.proof_url ? (
        <a href={e.proof_url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl bg-[#57534E]"><img src={e.proof_url} alt="Bon signé" className="max-h-72 w-full object-contain" /></a>
      ) : e ? <Card className="items-center py-6 text-center text-sm text-[#5B6472]">Pas de photo du bon pour cette livraison.</Card> : null}
      {d.count > 1 && (
        <div className="flex items-center justify-between">
          <button disabled={d.index === 0} onClick={() => setSp({ i: String(d.index - 1) })} className="flex items-center gap-1 text-sm font-semibold text-[#0B57D0] disabled:opacity-30"><ChevronLeft className="h-4 w-4" />Précédente</button>
          <span className="text-sm text-[#5B6472]">Livraison {d.index + 1} sur {d.count}</span>
          <button disabled={d.index >= d.count - 1} onClick={() => setSp({ i: String(d.index + 1) })} className="flex items-center gap-1 text-sm font-semibold text-[#0B57D0] disabled:opacity-30">Suivante<ChevronRight className="h-4 w-4" /></button>
        </div>
      )}
      <Card className="gap-1">
        <p className="m-0 text-[18px] font-bold">{d.ref}{d.client ? ` · ${d.client}` : ''}</p>
        <span className={cn('inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold', tone)}><span className="h-1.5 w-1.5 rounded-full bg-current" />
          {d.status === 'cancelled' ? 'Annulée' : d.delivery_status === 'full' ? 'Livrée' : d.delivery_status === 'partial' ? 'Livrée en partie' : 'Pas encore livrée'}</span>
        {e && (
          <div className="mt-1 text-[15px]">
            {row('Livré par', e.by_user_id ? <Link to={`/patron/equipe/${e.by_user_id}`} className="text-[#0B57D0] no-underline">{e.by || '—'}</Link> : e.by || '—')}
            {row('Reçu par', e.handed_to || 'Non précisé')}
            {row('Heure', whenLabel(e.at))}
          </div>
        )}
      </Card>
      <Card className="gap-1">
        <p className="m-0 text-[17px] font-bold">{e ? 'Ce qui a été remis' : 'Articles'}</p>
        {(e ? e.items : d.items).map((it, k) => <div key={k}>{row(it.name, `× ${it.qty}`)}</div>)}
        {e && row('Encaissé à la livraison', F(e.collected))}
        {row('Total de la commande', F(d.total))}
        {row('Reste dû par le client', <span className={d.due > 0 ? 'font-bold text-[#C2410C]' : 'text-[#15803D]'}>{d.due > 0 ? F(d.due) : 'Rien, tout est payé'}</span>)}
      </Card>
      <Card className="gap-0">
        <p className="m-0 mb-2 text-[17px] font-bold">Suivi</p>
        {d.steps.map((s, k) => (
          <div key={k} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span className={cn('flex h-7 w-7 items-center justify-center rounded-full', s.done ? 'bg-[#15803D] text-white' : 'border-2 border-[#D0D5DD] bg-white')}>{s.done && <Check className="h-4 w-4" />}</span>
              {k < d.steps.length - 1 && <span className={cn('w-0.5 flex-1', s.done ? 'bg-[#15803D]' : 'bg-[#D0D5DD]')} />}
            </div>
            <div className="pb-4">
              <p className={cn('m-0 font-semibold', !s.done && 'text-[#5B6472]')}>{s.title}</p>
              <p className="m-0 text-sm text-[#5B6472]">{[s.at ? whenLabel(s.at) : null, s.sub].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
        ))}
      </Card>
      {d.payments.length > 0 && (
        <Card className="gap-1">
          <p className="m-0 text-[17px] font-bold">Paiements</p>
          {d.payments.map((p, k) => <div key={k}>{row(`${whenLabel(p.at)} · ${p.method}${p.by ? ` · ${p.by.split(' ')[0]}` : ''}`, F(p.amount))}</div>)}
        </Card>
      )}
    </div>
  );
}

// ─── S11 · Caisse d'un employé ──────────────────────────────────────────────
export default function PatronCaisse() {
  const { uid = '' } = useParams();
  const nav = useNavigate();
  const [c, setC] = useState<EmployeeCash | null>(null);
  const [confirm, setConfirm] = useState(false);
  const load = useCallback(() => sGet<EmployeeCash>(`/cash/${uid}`).then(setC).catch((e) => { toast.error(errMsg(e)); nav(-1); }), [uid, nav]);
  useEffect(() => { load(); }, [load]);
  if (!c) return <><TopBar title="Caisse de l'employé" /><Spinner /></>;
  const line = (k: string, v: string, cls?: string) => <div className="flex items-center justify-between py-1.5"><span className="text-[#5B6472]">{k}</span><span className={cn('font-semibold', cls)}>{v}</span></div>;

  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Caisse de l'employé" back={`/patron/equipe/${uid}`} />
      <Card>
        <div className="flex items-center gap-3">
          <Avatar name={c.name} />
          <div className="min-w-0"><p className="m-0 text-lg font-bold">{c.name}</p><p className="m-0 text-sm text-[#5B6472]">{c.position || 'Employé'}</p></div>
        </div>
        <div className={cn('rounded-xl px-4 py-3.5', c.owed > 0 ? 'bg-[#FEF0E6] text-[#9A3412]' : 'bg-[#DCFCE7] text-[#15803D]')}>
          <p className="m-0 text-sm">{c.owed > 0 ? 'Espèces à vous remettre' : c.owed < 0 ? 'Vous lui devez' : 'Rien à remettre'}</p>
          <p className="m-0 text-[32px] font-bold leading-tight">{F(Math.abs(c.owed))}</p>
        </div>
      </Card>
      <Card className="gap-0">
        <p className="m-0 mb-1 text-[17px] font-bold">Calcul</p>
        {line('Espèces encaissées', `+ ${F(c.collected)}`, 'text-[#15803D]')}
        {line('Dépenses payées avec la caisse', `− ${F(c.spent)}`, 'text-[#B42318]')}
        {line('Déjà remis', F(c.handed))}
        <div className="mt-1 border-t border-[#E4E7EC] pt-1">{line('Reste à remettre', F(c.owed), c.owed > 0 ? 'text-[#C2410C]' : undefined)}</div>
        <p className="m-0 mt-1 text-sm text-[#5B6472]">Wave et Orange Money arrivent directement sur le compte : rien à remettre. Suivi depuis le {new Date(c.since).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.</p>
      </Card>
      <Card className="gap-0">
        <p className="m-0 border-b border-[#E4E7EC] pb-2 text-[17px] font-bold">Mouvements</p>
        {c.moves.length === 0 && <p className="m-0 py-6 text-center text-sm text-[#5B6472]">Aucun mouvement d'espèces.</p>}
        {c.moves.map((m, k) => {
          const inner = (
            <div className={cn('flex items-start justify-between gap-3 py-3', k > 0 && 'border-t border-[#F2F4F7]')}>
              <div className="min-w-0"><p className="m-0 font-semibold">{m.title}</p><p className="m-0 text-sm text-[#5B6472]">{[m.sub, whenLabel(m.at)].filter(Boolean).join(' · ')}</p></div>
              <span className={cn('shrink-0 text-[16px] font-bold', m.amount > 0 ? 'text-[#15803D]' : m.kind === 'handover' ? 'text-[#344054]' : 'text-[#B42318]')}>{m.amount > 0 ? '+ ' : '− '}{F(Math.abs(m.amount))}</span>
            </div>
          );
          return m.link ? <Link key={m.id} to={m.link} className="block text-[#101828] no-underline">{inner}</Link> : <div key={m.id}>{inner}</div>;
        })}
      </Card>
      <div className="sticky bottom-[calc(57px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-2 border-t border-[#E4E7EC] bg-white px-4 py-3">
        <div>
          <button disabled={c.owed <= 0} onClick={() => setConfirm(true)} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0B57D0] text-[16px] font-semibold text-white disabled:opacity-50">
            <Banknote className="h-5 w-5" />Confirmer une remise
          </button>
        </div>
      </div>
      {confirm && <ConfirmHandover c={c} onClose={() => setConfirm(false)} onDone={() => { setConfirm(false); load(); }} />}
    </div>
  );
}

// ─── S12 · Confirmer une remise d'espèces ───────────────────────────────────
function ConfirmHandover({ c, onClose, onDone }: { c: EmployeeCash; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(Math.max(0, c.owed));
  const [counted, setCounted] = useState(false);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const r = await sPost<{ owed: number }>(`/cash/${c.user_id}/handover`, { amount, counted });
      toast.success(r.owed > 0 ? `Remise confirmée · reste ${F(r.owed)}` : 'Remise confirmée');
      onDone();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-5" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="remise-title">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#DCFCE7] text-[#15803D]"><Banknote className="h-6 w-6" /></span>
        <h2 id="remise-title" className="m-0 mt-3 text-xl font-bold">Confirmer la remise d'espèces</h2>
        <p className="m-0 mt-1 text-[15px] text-[#5B6472]">{c.first_name} vous remet l'argent encaissé. Une notification lui confirme le montant.</p>
        <label className="mt-4 block text-sm font-semibold text-[#344054]">Montant reçu de {c.first_name}</label>
        <div className="mt-1 flex items-center rounded-xl border-2 border-[#0B57D0] px-4 py-2.5">
          <input inputMode="numeric" value={amount ? amount.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ') : ''} onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, '')) || 0)}
            className="min-w-0 flex-1 bg-transparent text-[28px] font-bold outline-none" aria-label="Montant reçu" />
          <span className="text-sm text-[#5B6472]">F CFA</span>
        </div>
        {amount < c.owed && amount > 0 && <p className="m-0 mt-1 text-sm text-[#B54708]">Il restera {F(c.owed - amount)} à remettre.</p>}
        <label className="mt-3 flex items-center gap-3 font-semibold">
          <input type="checkbox" checked={counted} onChange={(e) => setCounted(e.target.checked)} className="h-6 w-6 accent-[#0B57D0]" />J'ai compté les billets
        </label>
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button onClick={onClose} className="flex h-12 items-center justify-center rounded-xl border-[1.5px] border-[#0B57D0] font-semibold text-[#0B57D0]">Annuler</button>
          <button disabled={!counted || amount <= 0 || amount > c.owed || busy} onClick={send} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#15803D] font-semibold text-white disabled:opacity-50">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}Confirmer
          </button>
        </div>
      </div>
    </div>
  );
}
