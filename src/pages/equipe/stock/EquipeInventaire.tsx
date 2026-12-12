// E22 · Comptage · E23 · Fin d'inventaire (et consultation d'un inventaire passé)
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Info, Loader2, Search, Send } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { COUNT_REASONS, F, isBigGap, wGet, wPatch, wSend, type Inventory, type InventoryLine, type LineStatus } from '@/lib/equipe';
import { ETopBar } from '../EquipeLayout';
import { BottomBar, btnOutline, btnPrimary } from '../ventes/ui';
import { Spinner } from '../ventes/EquipeVentes';
import { inputCls } from '../ventes/EquipeClient';
import { CountInput, ProductThumb, ScanButton } from './ui';

const BACK = '/equipe/stock?vue=inventaires';
const diffOf = (l: InventoryLine) => (l.counted == null ? null : l.counted - (l.expected ?? l.stock));
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export default function EquipeInventaire() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const [inv, setInv] = useState<Inventory | null>(null);
  const [step, setStep] = useState<'count' | 'finish'>('count');
  const load = useCallback(() => wGet<Inventory>(`/inventories/${id}`).then(setInv).catch((e) => { toast.error(errMsg(e)); nav(BACK, { replace: true }); }), [id, nav]);
  useEffect(() => { load(); }, [load]);

  if (!inv) return <><ETopBar title="Inventaire" back={BACK} /><Spinner /></>;
  if (inv.status !== 'EN_COURS' || !inv.mine) return <Summary inv={inv} />;
  return step === 'finish'
    ? <Finish inv={inv} onBack={() => setStep('count')} onDone={() => { setStep('count'); load(); }} />
    : <Count inv={inv} setInv={setInv} onFinish={() => setStep('finish')} />;
}

// ─── E22 · Comptage ─────────────────────────────────────────────────────────
function Count({ inv, setInv, onFinish }: { inv: Inventory; setInv: (fn: (i: Inventory | null) => Inventory | null) => void; onFinish: () => void }) {
  const nav = useNavigate();
  const [text, setText] = useState('');
  const [flushing, setFlushing] = useState(false);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const saving = useRef(new Map<string, Promise<unknown>>());
  const values = useRef(new Map<string, number | null>());

  const patchLine = (pid: string, patch: Partial<InventoryLine>) =>
    setInv((i) => i && { ...i, lines: i.lines.map((l) => (l.product_id === pid ? { ...l, ...patch } : l)) });
  const send = (pid: string) => {
    timers.current.delete(pid);
    const counted = values.current.get(pid) ?? null;
    const p = wPatch<{ expected: number | null; counted: number | null }>(`/inventories/${inv.id}/lines/${pid}`, { counted })
      .then((r) => { if (values.current.get(pid) === counted) patchLine(pid, { expected: r.expected }); })
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => { if (saving.current.get(pid) === p) saving.current.delete(pid); });
    saving.current.set(pid, p);
  };
  const change = (l: InventoryLine, n: number | null) => {
    patchLine(l.product_id, { counted: n, expected: n == null ? null : l.expected ?? l.stock });
    values.current.set(l.product_id, n);
    clearTimeout(timers.current.get(l.product_id));
    timers.current.set(l.product_id, setTimeout(() => send(l.product_id), 500));
  };
  const flush = async () => {
    for (const pid of [...timers.current.keys()]) { clearTimeout(timers.current.get(pid)); send(pid); }
    await Promise.all(saving.current.values());
  };
  useEffect(() => () => { for (const pid of [...timers.current.keys()]) { clearTimeout(timers.current.get(pid)); send(pid); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const counted = inv.lines.filter((l) => l.counted != null).length;
  const needle = text.trim().toLowerCase();
  const shown = needle ? inv.lines.filter((l) => l.name.toLowerCase().includes(needle) || (l.sku || '').toLowerCase().includes(needle)) : inv.lines;
  const scanned = (code: string) => {
    const hit = inv.lines.find((l) => (l.sku || '').toLowerCase() === code.toLowerCase());
    if (!hit) return toast.info(`Pas de produit ${code} dans cet inventaire`);
    setText(hit.sku || code);
  };
  const leave = async () => { setFlushing(true); await flush(); nav(BACK); };
  const finish = async () => { setFlushing(true); await flush(); setFlushing(false); onFinish(); };
  const abandon = async () => {
    if (!window.confirm('Abandonner cet inventaire ? Rien ne sera corrigé.')) return;
    try { await wSend(`/inventories/${inv.id}/cancel`); nav(BACK, { replace: true }); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <div className="flex flex-col gap-3 pb-28">
      <ETopBar title={inv.label} subtitle="Inventaire en cours" back={BACK} />
      <div className="rounded-2xl border border-[#E4E7EC] bg-white p-3.5">
        <div className="flex items-baseline justify-between"><span className="text-[15px] font-bold">{counted} sur {inv.lines.length} comptés</span><span className="text-[13px] text-[#5B6472]">{Math.round((counted / inv.lines.length) * 100)} %</span></div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#F2F4F7]"><div className="h-full rounded-full bg-[#0B57D0] transition-all" style={{ width: `${(counted / inv.lines.length) * 100}%` }} /></div>
      </div>
      {inv.lines.length > 6 && (
        <div className="flex gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl border border-[#E4E7EC] bg-white px-3.5 py-3">
            <Search className="h-5 w-5 shrink-0 text-[#5B6472]" />
            <input value={text} onChange={(e) => setText(e.target.value)} type="search" placeholder="Aller au produit" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
          </label>
          <ScanButton onCode={scanned} />
        </div>
      )}
      <div className="flex flex-col gap-2.5">
        {shown.map((l) => {
          const d = diffOf(l);
          return (
            <div key={l.product_id} className={cn('rounded-2xl border bg-white p-3', d == null ? 'border-[#E4E7EC]' : d === 0 ? 'border-[#ABEFC6]' : 'border-[#FEC84B]')}>
              <div className="flex items-center gap-3">
                <ProductThumb name={l.name} url={l.image_url} className="h-12 w-12" />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[15px] font-bold">{l.name}</p>
                  <p className="m-0 text-[13px] text-[#5B6472]">
                    Attendu {l.expected ?? l.stock} ·{' '}
                    {d == null ? <span>À compter</span> : d === 0 ? <span className="font-semibold text-[#15803D]">Conforme</span> : <span className="font-semibold text-[#B54708]">Écart {signed(d)}</span>}
                  </p>
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <span className="truncate text-xs text-[#98A2B3]">{l.sku || ''}</span>
                <CountInput nullable value={l.counted} onChange={(n) => change(l, n)} />
              </div>
            </div>
          );
        })}
        {shown.length === 0 && <p className="py-6 text-center text-sm text-[#5B6472]">Aucun produit ne correspond.</p>}
      </div>
      <button onClick={abandon} className="mt-2 self-center text-sm font-semibold text-[#B42318]">Abandonner cet inventaire</button>
      <BottomBar>
        <button className={btnOutline} disabled={flushing} onClick={leave}>Plus tard</button>
        <button className={btnPrimary} disabled={flushing || counted === 0} onClick={finish}>{flushing && <Loader2 className="h-5 w-5 animate-spin" />}Terminer</button>
      </BottomBar>
    </div>
  );
}

// ─── E23 · Fin d'inventaire ─────────────────────────────────────────────────
function Finish({ inv, onBack, onDone }: { inv: Inventory; onBack: () => void; onDone: () => void }) {
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const counted = inv.lines.filter((l) => l.counted != null);
  const gaps = counted.filter((l) => diffOf(l) !== 0);
  const big = gaps.filter((l) => isBigGap(diffOf(l)!, l.price));
  const left = inv.lines.length - counted.length;
  const ready = gaps.every((l) => reasons[l.product_id]);

  const send = async () => {
    setBusy(true);
    try {
      const r = await wSend<{ applied: number; waiting: number }>(`/inventories/${inv.id}/finish`, { reasons });
      toast.success(r.waiting ? `Inventaire envoyé · ${r.waiting} écart(s) chez le patron` : 'Inventaire terminé, stock corrigé');
      onDone();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-3 pb-28">
      <ETopBar title="Terminer l'inventaire" subtitle={inv.label} />
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat n={counted.length} label="comptés" />
        <Stat n={counted.length - gaps.length} label="conformes" tone="text-[#15803D]" />
        <Stat n={gaps.length} label="écarts" tone={gaps.length ? 'text-[#B54708]' : undefined} />
      </div>
      {left > 0 && <p className="m-0 flex gap-2 rounded-xl bg-[#F2F4F7] p-3 text-[13px] text-[#344054]"><Info className="h-4 w-4 shrink-0" />{left} produit(s) non compté(s) : leur stock ne change pas.</p>}

      {gaps.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-[#ABEFC6] bg-[#F6FEF9] p-5 text-center">
          <CheckCircle2 className="h-10 w-10 text-[#15803D]" />
          <p className="m-0 font-semibold">Aucun écart : le stock est juste.</p>
        </div>
      ) : (
        <>
          <h2 className="m-0 text-[17px] font-bold">Écarts à expliquer</h2>
          {gaps.map((l) => {
            const d = diffOf(l)!;
            const isBig = isBigGap(d, l.price);
            return (
              <div key={l.product_id} className="rounded-2xl border border-[#E4E7EC] bg-white p-3.5">
                <div className="flex items-center gap-3">
                  <ProductThumb name={l.name} url={l.image_url} className="h-11 w-11" />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[15px] font-bold">{l.name}</p>
                    <p className="m-0 text-[13px] text-[#5B6472]">Attendu {l.expected} · compté {l.counted}</p>
                  </div>
                  <div className="text-right">
                    <p className={cn('m-0 text-[18px] font-bold', d > 0 ? 'text-[#15803D]' : 'text-[#B42318]')}>{signed(d)}</p>
                    <p className="m-0 text-xs text-[#5B6472]">{F(Math.abs(d) * l.price)}</p>
                  </div>
                </div>
                {isBig && <span className="mt-2 inline-flex rounded-full bg-[#FEF0C7] px-2.5 py-0.5 text-xs font-semibold text-[#B54708]">Part chez le patron</span>}
                <select value={reasons[l.product_id] || ''} onChange={(e) => setReasons((r) => ({ ...r, [l.product_id]: e.target.value }))}
                  className={cn(inputCls, 'mt-2.5', !reasons[l.product_id] && 'text-[#98A2B3]')}>
                  <option value="">Motif de l'écart *</option>
                  {COUNT_REASONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
              </div>
            );
          })}
          {gaps.length > big.length && <p className="m-0 flex gap-2 rounded-xl bg-[#EAF1FE] p-3 text-[13px] text-[#0B3B8C]"><Info className="h-4 w-4 shrink-0" />Les petits écarts corrigent le stock tout de suite.</p>}
          {big.length > 0 && <p className="m-0 flex gap-2 rounded-xl bg-[#FFFAEB] p-3 text-[13px] text-[#93370D]"><Info className="h-4 w-4 shrink-0" />Plus de 5 unités ou plus de 100 000 F : le patron valide avant que le stock change.</p>}
        </>
      )}
      <BottomBar>
        <button className={btnOutline} onClick={onBack} disabled={busy}>Recompter</button>
        <button className={btnPrimary} disabled={!ready || busy} onClick={send}>{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}Envoyer</button>
      </BottomBar>
    </div>
  );
}

function Stat({ n, label, tone }: { n: number; label: string; tone?: string }) {
  return <div className="rounded-2xl border border-[#E4E7EC] bg-white py-3"><p className={cn('m-0 text-[22px] font-bold', tone)}>{n}</p><p className="m-0 text-xs text-[#5B6472]">{label}</p></div>;
}

// ─── Consultation (terminé, abandonné, ou démarré par quelqu'un d'autre) ─────
const LOOK: Record<LineStatus, { label: string; cls: string }> = {
  A_COMPTER: { label: 'Non compté', cls: 'bg-[#F2F4F7] text-[#5B6472]' },
  CONFORME: { label: 'Conforme', cls: 'bg-[#DCFCE7] text-[#15803D]' },
  APPLIQUE: { label: 'Stock corrigé', cls: 'bg-[#EAF1FE] text-[#0B57D0]' },
  EN_ATTENTE: { label: 'Chez le patron', cls: 'bg-[#FEF0C7] text-[#B54708]' },
  REFUSE: { label: 'Refusé', cls: 'bg-[#FEE4E2] text-[#B42318]' },
};
function Summary({ inv }: { inv: Inventory }) {
  const reason = (id: string | null) => COUNT_REASONS.find((r) => r.id === id)?.label;
  const date = new Date(inv.finished_at || inv.started_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  const sub = inv.status === 'EN_COURS' ? `En cours${inv.started_by_name ? ` · ${inv.started_by_name}` : ''}` : inv.status === 'ANNULE' ? `Abandonné le ${date}` : `Terminé le ${date}${inv.started_by_name ? ` · ${inv.started_by_name}` : ''}`;
  const lines = inv.status === 'EN_COURS' ? inv.lines : inv.lines.filter((l) => l.counted != null);
  return (
    <div className="flex flex-col gap-3 pb-6">
      <ETopBar title={inv.label} subtitle={sub} back={BACK} />
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat n={inv.counted} label="comptés" />
        <Stat n={inv.gaps} label="écarts" tone={inv.gaps ? 'text-[#B54708]' : undefined} />
        <Stat n={inv.waiting} label="chez le patron" tone={inv.waiting ? 'text-[#B54708]' : undefined} />
      </div>
      {lines.length === 0 && <p className="py-6 text-center text-sm text-[#5B6472]">Aucun produit compté.</p>}
      <div className="divide-y divide-[#F2F4F7] rounded-2xl border border-[#E4E7EC] bg-white">
        {lines.map((l) => {
          const d = diffOf(l);
          return (
            <div key={l.product_id} className="flex items-center gap-3 px-3.5 py-3">
              <ProductThumb name={l.name} url={l.image_url} className="h-10 w-10" />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[15px] font-semibold">{l.name}</p>
                <p className="m-0 truncate text-xs text-[#5B6472]">
                  {l.counted == null ? `Stock ${l.stock}` : `Attendu ${l.expected} · compté ${l.counted}`}{reason(l.reason) ? ` · ${reason(l.reason)}` : ''}
                </p>
                <span className={cn('mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold', LOOK[l.status].cls)}>{LOOK[l.status].label}</span>
              </div>
              {d != null && d !== 0 && <span className={cn('text-[16px] font-bold', d > 0 ? 'text-[#15803D]' : 'text-[#B42318]')}>{signed(d)}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
