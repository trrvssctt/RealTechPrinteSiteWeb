// E5 · Ventes : Commandes · Factures · Clients
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FilePlus2, Loader2, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { F, fmtPhone, wGet, type ClientRow, type InvoiceRow, type OrderCard } from '@/lib/equipe';
import { ClientAvatar, Empty, OrderCardView, Pill, Segmented, placedLabel } from './ui';
import { ClientSheet } from './EquipeClient';

type View = 'commandes' | 'factures' | 'clients';
const CHIPS = [
  { id: 'deliver', label: 'À livrer' },
  { id: 'collect', label: 'À encaisser' },
  { id: 'delivered', label: 'Livrées' },
  { id: 'cancelled', label: 'Annulées' },
] as const;
const PAGE = 30;

/** Recherche différée : évite une requête à chaque lettre. */
function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export default function EquipeVentes() {
  const [sp, setSp] = useSearchParams();
  const view = (['commandes', 'factures', 'clients'].includes(sp.get('vue') || '') ? sp.get('vue') : 'commandes') as View;
  const tab = sp.get('tab') || '';
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };

  return (
    <div className="flex flex-col gap-3">
      <h1 className="m-0 text-[22px] font-bold">Ventes</h1>
      <Segmented<View> value={view} onChange={(v) => { setText(''); set('vue', v === 'commandes' ? '' : v); }}
        options={[{ id: 'commandes', label: 'Commandes' }, { id: 'factures', label: 'Factures' }, { id: 'clients', label: 'Clients' }]} />
      <label className="flex items-center gap-2.5 rounded-2xl border border-[#E4E7EC] bg-white px-3.5 py-3">
        <Search className="h-5 w-5 shrink-0 text-[#5B6472]" />
        <input value={text} onChange={(e) => setText(e.target.value)} type="search" enterKeyHint="search"
          placeholder={view === 'clients' ? 'Nom ou téléphone du client' : view === 'factures' ? 'Numéro, client ou téléphone' : 'Nom, téléphone ou article'}
          className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#98A2B3]" />
      </label>
      {view === 'commandes' && <Orders tab={tab} setTab={(t) => set('tab', t === tab ? '' : t)} search={search} />}
      {view === 'factures' && <Invoices search={search} />}
      {view === 'clients' && <Clients search={search} />}
    </div>
  );
}

function Orders({ tab, setTab, search }: { tab: string; setTab: (t: string) => void; search: string }) {
  const [rows, setRows] = useState<OrderCard[] | null>(null);
  const [counts, setCounts] = useState<{ deliver: number; collect: number } | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async (offset: number) => {
    const my = ++seq.current;
    setBusy(true);
    try {
      const qs = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      if (tab) qs.set('tab', tab);
      if (search) qs.set('q', search);
      const data = await wGet<OrderCard[]>(`/orders?${qs}`);
      if (my !== seq.current) return;
      setRows((prev) => (offset ? [...(prev || []), ...data] : data));
      setMore(data.length === PAGE);
    } catch (e) {
      if (my === seq.current) toast.error(errMsg(e));
    } finally {
      if (my === seq.current) setBusy(false);
    }
  }, [tab, search]);

  useEffect(() => { setRows(null); load(0); }, [load]);
  useEffect(() => { wGet<{ deliver: number; collect: number }>('/counts').then(setCounts).catch(() => {}); }, [tab]);

  return (
    <>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {CHIPS.map((c) => {
          const n = c.id === 'deliver' ? counts?.deliver : c.id === 'collect' ? counts?.collect : undefined;
          return (
            <button key={c.id} onClick={() => setTab(c.id)}
              className={cn('shrink-0 rounded-full border px-4 py-2 text-[15px] font-semibold', tab === c.id ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#E4E7EC] bg-white text-[#101828]')}>
              {c.label}{n ? ` ${n}` : ''}
            </button>
          );
        })}
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty>{search ? 'Aucune vente ne correspond à la recherche.' : 'Aucune vente ici pour le moment.'}</Empty> : (
        <div className="flex flex-col gap-3">
          {rows.map((o) => <OrderCardView key={o.id} o={o} />)}
          {more && <MoreButton busy={busy} onClick={() => load(rows.length)} />}
        </div>
      )}
    </>
  );
}

const INV_TYPE = { definitive: ['Définitive', 'green'], acompte: ['Acompte', 'orange'], proforma: ['Proforma', 'violet'] } as const;
function Invoices({ search }: { search: string }) {
  const [rows, setRows] = useState<InvoiceRow[] | null>(null);
  useEffect(() => {
    let live = true;
    setRows(null);
    wGet<InvoiceRow[]>(`/invoices?limit=60${search ? `&q=${encodeURIComponent(search)}` : ''}`)
      .then((r) => live && setRows(r)).catch((e) => toast.error(errMsg(e)));
    return () => { live = false; };
  }, [search]);
  return (
    <>
      <Link to="/equipe/ventes/nouvelle?proforma=1" className="flex items-center justify-center gap-2 rounded-2xl border-[1.5px] border-[#6D28D9] bg-white py-3 text-[15px] font-semibold text-[#6D28D9] no-underline">
        <FilePlus2 className="h-5 w-5" />Nouvelle proforma
      </Link>
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty>Aucune facture trouvée.</Empty> : (
        <div className="flex flex-col gap-3">
          {rows.map((i) => {
            const [label, tone] = INV_TYPE[i.invoice_type];
            const cancelled = i.status === 'cancelled';
            return (
              <Link key={i.id} to={`/equipe/ventes/facture/${i.id}`} className="block rounded-2xl border border-[#E4E7EC] bg-white p-4 text-[#101828] no-underline">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="m-0 truncate text-[17px] font-bold">{i.client?.name || i.client?.phone || 'Client'}</p>
                    <p className="m-0 text-[13px] text-[#5B6472]">{i.invoice_number} · {placedLabel(i.issued_at)}</p>
                  </div>
                  <p className={cn('m-0 shrink-0 text-[17px] font-bold', cancelled && 'text-[#98A2B3] line-through')}>{F(i.total_amount)}</p>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="text-[13px] text-[#5B6472]">
                    {cancelled ? 'Annulée' : i.invoice_type === 'proforma' ? (i.status === 'converted' ? 'Transformée en commande' : 'Rien n\'est vendu') : i.paid < i.total_amount ? `Reste ${F(i.total_amount - i.paid)}` : 'Payée'}
                  </span>
                  <Pill tone={cancelled ? 'gray' : tone}>{label}</Pill>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}

function Clients({ search }: { search: string }) {
  const [rows, setRows] = useState<ClientRow[] | null>(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => {
    wGet<ClientRow[]>(`/clients?limit=60${search ? `&q=${encodeURIComponent(search)}` : ''}`).then(setRows).catch((e) => toast.error(errMsg(e)));
  }, [search]);
  useEffect(() => { setRows(null); load(); }, [load]);
  return (
    <>
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty>Aucun client trouvé.</Empty> : (
        <div className="flex flex-col gap-3">
          {rows.map((c) => (
            <Link key={c.id} to={`/equipe/ventes/client/${c.id}`} className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-4 text-[#101828] no-underline">
              <ClientAvatar name={c.full_name} />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[17px] font-bold">{c.full_name}</p>
                <p className="m-0 text-[13px] text-[#5B6472]">{[fmtPhone(c.phone), `${c.orders} commande${c.orders > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</p>
              </div>
              {c.due > 0 && <span className="shrink-0 rounded-full bg-[#FEF0E6] px-2.5 py-1 text-xs font-semibold text-[#C2410C]">Reste {F(c.due)}</span>}
            </Link>
          ))}
        </div>
      )}
      <button onClick={() => setAdding(true)} className="flex items-center justify-center gap-2 rounded-2xl border-[1.5px] border-[#0B57D0] bg-white py-3.5 text-[16px] font-semibold text-[#0B57D0]">
        <Plus className="h-5 w-5" />Ajouter un client
      </button>
      <ClientSheet open={adding} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />
    </>
  );
}

export const Spinner = () => <div className="flex justify-center py-14"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
function MoreButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={busy} className="flex items-center justify-center gap-2 py-3 text-[15px] font-semibold text-[#0B57D0] disabled:opacity-50">
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}Voir plus
    </button>
  );
}
