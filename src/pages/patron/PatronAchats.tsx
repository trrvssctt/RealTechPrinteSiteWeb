import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle, ArrowLeft, Banknote, Building2, Check, ChevronRight, Info, Loader2, MessageCircle, Phone, Plus, Search, Smartphone, Truck, Wallet, X,
} from 'lucide-react';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { PhotoField } from '@/components/achats/Pickers';
import { cn } from '@/lib/utils';
import { dateFr, errMsg, fcfa, num, todayIso } from '@/lib/immo';
import {
  achatsGet, achatsSend, inCurrency, KIND, PO_STATUS, pct, termsText, CURRENCY_LABEL,
  type PoListItem, type PurchaseOrder, type ReorderRow, type Supplier, type SupplierPayMethod, type SupplierProduct,
} from '@/lib/achats';
import { REORDER_DRAFT_KEY, type ReorderDraft } from '@/pages/admin/achats/BonForm';
import { Card, Muted } from './PatronLayout';

// ─── Éléments communs (mobile) ───────────────────────────────────────────────
const TONE: Record<string, string> = {
  gray: 'bg-[#F2F4F7] text-[#344054]', orange: 'bg-[#FEF0C7] text-[#B54708]', blue: 'bg-[#EAF1FE] text-[#0B57D0]',
  violet: 'bg-[#EDE9FE] text-[#6D28D9]', green: 'bg-[#DCFCE7] text-[#15803D]', red: 'bg-[#FEE4E2] text-[#B42318]', amber: 'bg-[#FEF0C7] text-[#B54708]',
};
export function MPill({ tone, children, dot = true }: { tone: string; children: React.ReactNode; dot?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', TONE[tone] || TONE.gray)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}{children}
    </span>
  );
}
export const PoPill = ({ status }: { status: PurchaseOrder['status'] }) => <MPill tone={PO_STATUS[status][1]}>{PO_STATUS[status][0]}</MPill>;

export function Initials({ name, className }: { name: string; className?: string }) {
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  return <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EAF1FE] text-sm font-bold text-[#0B57D0]', className)}>{ini}</div>;
}

export function TopBar({ title, subtitle, back, right }: { title: string; subtitle?: string; back?: string; right?: React.ReactNode }) {
  const nav = useNavigate();
  return (
    <div className="-mx-4 -mt-4 mb-1 flex items-center gap-2 border-b border-[#E4E7EC] bg-white px-2 py-2.5">
      <button aria-label="Retour" onClick={() => (back ? nav(back) : nav(-1))} className="flex h-10 w-10 items-center justify-center rounded-lg"><ArrowLeft className="h-5 w-5" /></button>
      <div className="min-w-0 flex-1">
        <h1 className="m-0 truncate text-lg font-bold leading-tight">{title}</h1>
        {subtitle && <p className="m-0 truncate text-xs text-[#5B6472]">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

const waLink = (phone: string) => {
  let d = phone.replace(/\D/g, '');
  if (d.length === 9) d = `221${d}`;
  return `https://wa.me/${d}`;
};
export function ContactButtons({ phone, solidWhatsapp }: { phone: string | null; solidWhatsapp?: boolean }) {
  if (!phone) return null;
  return (
    <div className="grid grid-cols-2 gap-2">
      <a href={`tel:${phone}`} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-[#0B57D0] text-sm font-semibold text-[#0B57D0] no-underline"><Phone className="h-4 w-4" />Appeler</a>
      <a href={waLink(phone)} target="_blank" rel="noreferrer"
        className={cn('flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold no-underline', solidWhatsapp ? 'bg-[#15803D] text-white' : 'border border-[#0B57D0] text-[#0B57D0]')}>
        <MessageCircle className="h-4 w-4" />WhatsApp
      </a>
    </div>
  );
}

const Spinner = () => <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

// ─── M3 · M8 · M9 : Fournisseurs et achats (3 onglets) ──────────────────────
type Tab = 'commandes' | 'fournisseurs' | 'stock';
const PO_FILTERS: { key: string; label: string; match: (o: PoListItem) => boolean }[] = [
  { key: 'valider', label: 'À valider', match: (o) => o.status === 'A_VALIDER' },
  { key: 'cours', label: 'En cours', match: (o) => ['ENVOYE', 'PARTIEL'].includes(o.status) || (o.status === 'RECU' && Number(o.received_value) - Number(o.amount_paid) > 0.5) },
  { key: 'retard', label: 'En retard', match: (o) => o.is_late || o.is_payment_late },
  { key: 'recus', label: 'Reçues', match: (o) => ['RECU', 'SOLDE'].includes(o.status) },
  { key: 'brouillons', label: 'Brouillons', match: (o) => o.status === 'BROUILLON' },
];

export default function PatronAchats() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'commandes';
  const nav = useNavigate();
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Fournisseurs et achats" back="/patron/plus"
        right={<button aria-label="Rechercher" onClick={() => setSearching(!searching)} className="flex h-10 w-10 items-center justify-center"><Search className="h-5 w-5" /></button>} />
      <div className="-mx-4 -mt-1 flex border-b border-[#E4E7EC] bg-white">
        {([['commandes', 'Commandes'], ['fournisseurs', 'Fournisseurs'], ['stock', 'Stock bas']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setParams({ tab: k }, { replace: true })}
            className={cn('flex-1 border-b-2 py-3 text-sm font-semibold', tab === k ? 'border-[#0B57D0] text-[#0B57D0]' : 'border-transparent text-[#5B6472]')}>{l}</button>
        ))}
      </div>
      {(searching || tab === 'fournisseurs') && (
        <div className="relative">
          <Search className="absolute left-3 top-3 h-4 w-4 text-[#98A2B3]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus={searching} placeholder={tab === 'fournisseurs' ? 'Nom ou téléphone' : 'N° de bon, fournisseur…'}
            className="h-11 w-full rounded-xl border border-[#E4E7EC] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#0B57D0]" />
        </div>
      )}
      {tab === 'commandes' && <PoTab q={q} />}
      {tab === 'fournisseurs' && <SupplierTab q={q} />}
      {tab === 'stock' && <StockTab />}
      {tab !== 'stock' && (
        <button aria-label="Nouveau bon de commande" onClick={() => nav('/patron/achats/bon/nouveau')}
          className="fixed bottom-24 right-5 z-20 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0B57D0] text-white shadow-lg"><Plus className="h-6 w-6" /></button>
      )}
    </div>
  );
}

function PoTab({ q }: { q: string }) {
  const [rows, setRows] = useState<PoListItem[] | null>(null);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    achatsGet<PoListItem[]>('/orders').then((r) => {
      setRows(r);
      setFilter(r.some((o) => o.status === 'A_VALIDER') ? 'valider' : 'cours');
    }).catch((e) => { toast.error(errMsg(e)); setRows([]); });
  }, []);
  if (!rows) return <Spinner />;
  const s = q.trim().toLowerCase();
  const base = rows.filter((o) => !s || o.number.toLowerCase().includes(s) || o.supplier_name.toLowerCase().includes(s));
  const f = PO_FILTERS.find((x) => x.key === filter);
  const shown = f ? base.filter(f.match) : base;
  const today = todayIso();
  return (
    <>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {PO_FILTERS.map((x) => {
          const n = base.filter(x.match).length;
          if (!n && x.key !== 'cours') return null;
          return (
            <button key={x.key} onClick={() => setFilter(filter === x.key ? '' : x.key)}
              className={cn('shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold', filter === x.key ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#E4E7EC] bg-white text-[#344054]')}>
              {x.label} · {n}
            </button>
          );
        })}
      </div>
      {shown.length === 0 && <Card className="items-center py-10 text-center"><Muted>Aucun bon dans cette vue.</Muted></Card>}
      {shown.map((o) => {
        const rec = pct(o.qty_received, o.qty_total);
        const due = Math.max(0, Number(o.received_value) - Number(o.amount_paid));
        const late = o.is_late && o.expected_date ? daysBetween(o.expected_date, today) : 0;
        return (
          <Link key={o.id} to={`/patron/achats/bon/${o.id}`} className="no-underline text-[#101828]">
            <Card className="gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="m-0 truncate font-semibold">{o.supplier_name}{o.company === 'albouraq' ? ' · Al Bouraq' : ''}</p>
                  <Muted>{o.number}</Muted>
                </div>
                <span className="shrink-0 text-lg font-bold tabular-nums">{num(o.total_xof)}</span>
              </div>
              {o.status !== 'BROUILLON' && o.status !== 'A_VALIDER' && (
                <div className="flex items-center gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E4E7EC]">
                    <div className={cn('h-full rounded-full', rec >= 100 ? 'bg-[#15803D]' : 'bg-[#6D28D9]')} style={{ width: `${rec}%` }} />
                  </div>
                  <Muted>Reçu {rec} %</Muted>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={cn('inline-flex items-center gap-1.5 text-sm', late ? 'text-[#B42318]' : 'text-[#344054]')}>
                  <Truck className="h-4 w-4" />
                  {o.status === 'A_VALIDER' ? `Préparé par ${o.created_by_name || '—'}`
                    : ['RECU', 'SOLDE'].includes(o.status) ? (due > 0.5 ? `Reçu · reste à payer ${num(due)}` : 'Reçu et payé')
                      : o.expected_date ? `Prévue le ${dateFr(o.expected_date, { day: 'numeric', month: 'short' })}${late ? ` · retard ${late} j` : ''}` : 'Date de livraison non fixée'}
                </span>
                <span className="flex gap-1.5">
                  {late > 0 && <MPill tone="red" dot={false}><AlertTriangle className="h-3 w-3" />Retard</MPill>}
                  <PoPill status={o.status} />
                </span>
              </div>
            </Card>
          </Link>
        );
      })}
    </>
  );
}

function SupplierTab({ q }: { q: string }) {
  const [rows, setRows] = useState<Supplier[] | null>(null);
  useEffect(() => { achatsGet<Supplier[]>('/suppliers').then(setRows).catch((e) => { toast.error(errMsg(e)); setRows([]); }); }, []);
  if (!rows) return <Spinner />;
  const s = q.trim().toLowerCase();
  const shown = rows.filter((r) => r.status === 'ACTIF' && (!s || r.name.toLowerCase().includes(s) || (r.phone || '').replace(/\s/g, '').includes(s.replace(/\s/g, ''))))
    .sort((a, b) => Number(b.balance_due) - Number(a.balance_due));
  const owing = rows.filter((r) => Number(r.balance_due) > 0.5);
  const total = owing.reduce((t, r) => t + Number(r.balance_due), 0);
  return (
    <>
      {total > 0 && (
        <div className="flex items-center justify-between rounded-xl bg-[#FEE4E2] px-4 py-3 text-[#B42318]">
          <span className="text-sm font-semibold">Total dû · {owing.length} fournisseur(s)</span>
          <span className="text-lg font-bold tabular-nums">{fcfa(total)}</span>
        </div>
      )}
      {shown.length === 0 && <Card className="items-center py-10 text-center"><Muted>Aucun fournisseur.</Muted></Card>}
      {shown.map((r) => (
        <Link key={r.id} to={`/patron/achats/fournisseur/${r.id}`} className="no-underline text-[#101828]">
          <Card className="flex-row items-center gap-3">
            <Initials name={r.name} />
            <div className="min-w-0 flex-1">
              <p className="m-0 font-semibold leading-snug">{r.name}</p>
              <Muted>{r.phone}</Muted>
            </div>
            {Number(r.balance_due) > 0.5 ? (
              <div className="text-right"><Muted>Solde dû</Muted><p className="m-0 text-lg font-bold tabular-nums text-[#B42318]">{num(r.balance_due)}</p></div>
            ) : <span className="text-sm text-[#5B6472]">À jour</span>}
          </Card>
        </Link>
      ))}
    </>
  );
}

function StockTab() {
  const nav = useNavigate();
  const [rows, setRows] = useState<ReorderRow[] | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [choose, setChoose] = useState(false);
  useEffect(() => {
    achatsGet<ReorderRow[]>('/reorder').then(setRows).catch((e) => { toast.error(errMsg(e)); setRows([]); });
    achatsGet<Supplier[]>('/suppliers').then((s) => setSuppliers(s.filter((x) => x.status === 'ACTIF'))).catch(() => {});
  }, []);
  const groups = useMemo(() => {
    const m = new Map<string, ReorderRow[]>();
    (rows || []).forEach((r) => m.set(r.supplier_id || '', [...(m.get(r.supplier_id || '') || []), r]));
    return [...m.entries()].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1));
  }, [rows]);
  if (!rows) return <Spinner />;
  const order = (supplierId: string, items: ReorderRow[]) => {
    const draft: ReorderDraft = {
      supplier_id: supplierId,
      lines: items.map((r) => ({ product_id: r.product_id, label: r.name, quantity: Math.max(1, r.suggested - r.on_order),
        unit_price: r.supplier_id === supplierId && r.last_price != null ? Number(r.last_price) : null, supplier_ref: r.supplier_id === supplierId ? r.supplier_ref : null })),
    };
    sessionStorage.setItem(REORDER_DRAFT_KEY, JSON.stringify(draft));
    nav('/patron/achats/bon/nouveau?from=reorder');
  };
  return (
    <>
      <Muted>{rows.length} produit(s) sous leur seuil · stock actuel / seuil</Muted>
      {rows.length === 0 && <Card className="items-center py-10 text-center"><Check className="h-8 w-8 text-[#15803D]" /><Muted>Tout le stock est au-dessus des seuils.</Muted></Card>}
      {groups.map(([sid, items]) => {
        const sup = suppliers.find((s) => s.id === sid);
        return (
          <Card key={sid || 'none'} className="gap-0 p-0">
            <div className="flex items-center gap-3 p-4">
              {sid ? <Initials name={items[0].supplier_name || '?'} className="bg-[#DCFCE7] text-[#15803D]" />
                : <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F2F4F7]"><Info className="h-5 w-5 text-[#5B6472]" /></div>}
              <div className="min-w-0 flex-1">
                <p className="m-0 font-semibold leading-snug">{sid ? items[0].supplier_name : 'Sans fournisseur principal'}</p>
                <Muted>{sid ? (sup?.lead_days != null ? `Livre en ${sup.lead_days} j` : termsText(sup || { payment_terms: 'COMPTANT', deposit_pct: null, credit_days: null })) : 'À rattacher avant de commander'}</Muted>
              </div>
              {sid ? (
                <button onClick={() => order(sid, items)} className="flex h-10 items-center gap-1.5 rounded-xl bg-[#0B57D0] px-3.5 text-sm font-semibold text-white"><Plus className="h-4 w-4" />Commander</button>
              ) : (
                <button onClick={() => setChoose(true)} className="h-10 rounded-xl border border-[#0B57D0] px-3.5 text-sm font-semibold text-[#0B57D0]">Choisir</button>
              )}
            </div>
            {items.map((r) => (
              <div key={r.product_id} className="flex items-center justify-between gap-2 border-t border-[#F2F4F7] px-4 py-3 text-sm">
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                {r.stock <= 0 && <MPill tone="red" dot={false}><AlertTriangle className="h-3 w-3" />Rupture</MPill>}
                <span className="shrink-0 tabular-nums"><b className="text-[#B42318]">{r.stock}</b><span className="text-[#98A2B3]"> / {r.threshold}</span></span>
              </div>
            ))}
            {!sid && (
              <Drawer open={choose} onOpenChange={setChoose}>
                <DrawerContent>
                  <DrawerHeader><DrawerTitle>Commander chez…</DrawerTitle></DrawerHeader>
                  <div className="max-h-[60vh] overflow-y-auto px-4 pb-6">
                    {suppliers.map((s) => (
                      <button key={s.id} onClick={() => { setChoose(false); order(s.id, items); }} className="flex w-full items-center gap-3 border-b border-[#F2F4F7] py-3 text-left">
                        <Initials name={s.name} className="h-9 w-9" /><span className="flex-1 font-semibold">{s.name}</span><ChevronRight className="h-4 w-4 text-[#98A2B3]" />
                      </button>
                    ))}
                    <p className="mt-3 text-xs text-[#5B6472]">Le fournisseur choisi devient le fournisseur principal de ces produits à la première réception.</p>
                  </div>
                </DrawerContent>
              </Drawer>
            )}
          </Card>
        );
      })}
    </>
  );
}

// ─── M8 · Fiche fournisseur ─────────────────────────────────────────────────
type SupplierDetail = Supplier & {
  products: SupplierProduct[]; orders: PoListItem[];
  stats: { bought_12m: string; order_count: number; real_lead_days: number | null; balance_due: string };
};

export function PatronFournisseur() {
  const { id } = useParams();
  const [s, setS] = useState<SupplierDetail | null>(null);
  const [pay, setPay] = useState(false);
  const load = useCallback(() => { achatsGet<SupplierDetail>(`/suppliers/${id}`).then(setS).catch((e) => toast.error(errMsg(e))); }, [id]);
  useEffect(load, [load]);
  if (!s) return <Spinner />;

  const owed = s.orders
    .filter((o) => ['PARTIEL', 'RECU'].includes(o.status) && Number(o.received_value) - Number(o.amount_paid) > 0.5)
    .sort((a, b) => (a.due_date || a.order_date).localeCompare(b.due_date || b.order_date));
  const balance = Number(s.stats.balance_due);
  const next = owed.find((o) => o.due_date)?.due_date;
  const inDays = next ? daysBetween(todayIso(), next) : null;

  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Fiche fournisseur" back="/patron/achats?tab=fournisseurs" />
      <Card className="gap-3">
        <div className="flex items-center gap-3">
          <Initials name={s.name} className="h-14 w-14 text-lg" />
          <div className="min-w-0">
            <p className="m-0 text-lg font-bold leading-snug">{s.name}</p>
            <div className="mt-1 flex flex-wrap gap-1.5"><MPill tone={KIND[s.kind][1]} dot={false}>{KIND[s.kind][0]}</MPill>{s.currency !== 'XOF' && <MPill tone="gray" dot={false}>{CURRENCY_LABEL[s.currency]}</MPill>}</div>
          </div>
        </div>
        <dl className="m-0 flex flex-col gap-2 text-sm">
          {[['Contact', s.contact_name], ['WhatsApp', s.phone], ['Conditions', `${termsText(s)}${s.lead_days != null ? ` · ${s.lead_days} jours` : ''}`]].filter(([, v]) => v).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3"><dt className="text-[#5B6472]">{k}</dt><dd className="m-0 text-right font-medium">{v}</dd></div>
          ))}
        </dl>
        <ContactButtons phone={s.phone} solidWhatsapp />
      </Card>

      <Card className="gap-1.5">
        <Muted>Solde dû</Muted>
        <p className={cn('m-0 text-3xl font-bold tabular-nums', balance > 0.5 ? 'text-[#B42318]' : 'text-[#15803D]')}>{fcfa(balance)}</p>
        {balance > 0.5 && next && <Muted>Échéance {dateFr(next, { day: 'numeric', month: 'short' })} · {inDays! < 0 ? `en retard de ${-inDays!} j` : inDays === 0 ? "aujourd'hui" : `dans ${inDays} jour(s)`}</Muted>}
        {balance > 0.5 && (
          <button onClick={() => setPay(true)} className="mt-2 flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0B57D0] font-semibold text-white"><Wallet className="h-5 w-5" />Payer</button>
        )}
      </Card>

      <Card className="gap-0 p-0">
        <div className="flex items-center justify-between p-4 pb-2"><h2 className="m-0 text-base font-semibold">Dernières commandes</h2>
          <Link to={`/patron/achats?tab=commandes`} className="text-sm font-semibold text-[#0B57D0] no-underline">Tout voir</Link></div>
        {s.orders.length === 0 && <p className="px-4 pb-4 text-sm text-[#5B6472]">Aucune commande.</p>}
        {s.orders.slice(0, 5).map((o) => (
          <Link key={o.id} to={`/patron/achats/bon/${o.id}`} className="flex items-center justify-between gap-2 border-t border-[#F2F4F7] px-4 py-3 text-[#101828] no-underline">
            <div><p className="m-0 font-semibold">{o.number}</p><Muted>{dateFr(o.order_date)}</Muted></div>
            <div className="flex flex-col items-end gap-1"><span className="font-bold tabular-nums">{num(o.total_xof)}</span><PoPill status={o.status} /></div>
          </Link>
        ))}
      </Card>

      {s.products.length > 0 && (
        <Card className="gap-0 p-0">
          <div className="flex items-center justify-between p-4 pb-2"><h2 className="m-0 text-base font-semibold">Produits fournis</h2><Muted>dernier prix</Muted></div>
          {s.products.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 border-t border-[#F2F4F7] px-4 py-3 text-sm">
              <span className="min-w-0 flex-1 truncate">{p.product_name}</span>
              <span className="font-bold tabular-nums">{p.last_price != null ? inCurrency(p.last_price, p.last_currency || 'XOF') : '—'}</span>
            </div>
          ))}
        </Card>
      )}

      <PaySheet open={pay} onClose={() => setPay(false)} supplierName={s.name}
        targets={owed.map((o) => ({ id: o.id, number: o.number, max: Number(o.received_value) - Number(o.amount_paid) }))}
        onDone={() => { setPay(false); load(); }} />
    </div>
  );
}

// ─── M10 · Payer un fournisseur ─────────────────────────────────────────────
// Le montant est réparti sur les bons dus, du plus ancien au plus récent (un paiement par bon).
const METHODS: { value: SupplierPayMethod; label: string; icon: JSX.Element }[] = [
  { value: 'cash', label: 'Espèces', icon: <Banknote className="h-5 w-5 text-[#15803D]" /> },
  { value: 'wave', label: 'Wave', icon: <Smartphone className="h-5 w-5 text-[#0369A1]" /> },
  { value: 'orange_money', label: 'Orange Money', icon: <Smartphone className="h-5 w-5 text-[#C2410C]" /> },
  { value: 'transfer', label: 'Virement', icon: <Building2 className="h-5 w-5 text-[#0B57D0]" /> },
];
export function PaySheet({ open, onClose, supplierName, targets, onDone }: {
  open: boolean; onClose: () => void; supplierName: string; targets: { id: string; number: string; max: number }[]; onDone: () => void;
}) {
  const total = Math.round(targets.reduce((t, x) => t + x.max, 0));
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<SupplierPayMethod | ''>('');
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setAmount(String(total)); setMethod(''); setPhoto(''); } }, [open, total]);
  const value = Math.round(Number(amount) || 0);

  const submit = async () => {
    if (!(value > 0)) return toast.error('Montant invalide');
    if (value > total) return toast.error(`Le paiement dépasse le solde dû (${fcfa(total)})`);
    if (!method) return toast.error('Choisissez le moyen de paiement');
    setBusy(true);
    let left = value;
    const done: string[] = [];
    try {
      for (const t of targets) {
        if (left <= 0) break;
        const part = Math.min(left, Math.round(t.max));
        if (part <= 0) continue;
        await achatsSend('POST', `/orders/${t.id}/payments`, { amount: part, method, paid_on: todayIso(), receipt_url: photo });
        done.push(t.number);
        left -= part;
      }
      toast.success(`Paiement de ${fcfa(value)} enregistré${done.length > 1 ? ` sur ${done.join(', ')}` : ''}`);
      onDone();
    } catch (e) {
      toast.error(`${done.length ? `Payé sur ${done.join(', ')}, puis erreur : ` : ''}${errMsg(e)}`);
      if (done.length) onDone();
    } finally { setBusy(false); }
  };

  return (
    <Drawer open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DrawerContent>
        <div className="mx-auto w-full max-w-md overflow-y-auto px-4 pb-6">
          <div className="flex items-start justify-between pt-2">
            <div><h2 className="m-0 text-xl font-bold">Payer {supplierName}</h2><Muted>Crée la dépense « Achats de marchandises »</Muted></div>
            <button aria-label="Fermer" onClick={onClose} className="p-1"><X className="h-5 w-5" /></button>
          </div>
          <label className="mt-4 block text-sm font-semibold text-[#344054]">Montant</label>
          <div className="mt-1 flex items-center rounded-xl border border-[#0B57D0] px-4">
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} className="h-14 flex-1 bg-transparent text-2xl font-bold outline-none" />
            <span className="text-sm font-semibold text-[#5B6472]">F CFA</span>
          </div>
          <p className="m-0 mt-1 text-xs text-[#5B6472]">Solde dû : {fcfa(total)} · ne peut pas être dépassé{targets.length > 1 ? ` · réparti sur ${targets.length} bons, du plus ancien au plus récent` : ''}</p>
          <label className="mt-4 block text-sm font-semibold text-[#344054]">Moyen de paiement</label>
          <div className="mt-1 grid grid-cols-2 gap-2">
            {METHODS.map((m) => (
              <button key={m.value} onClick={() => setMethod(m.value)}
                className={cn('relative flex flex-col items-start gap-2 rounded-xl border p-3 text-left font-semibold', method === m.value ? 'border-2 border-[#0B57D0] bg-[#F5F9FF]' : 'border-[#E4E7EC]')}>
                {m.icon}{m.label}
                {method === m.value && <Check className="absolute right-2 top-2 h-5 w-5 rounded-full bg-[#0B57D0] p-0.5 text-white" />}
              </button>
            ))}
          </div>
          <div className="mt-3"><PhotoField label="Photo du reçu" url={photo} setUrl={setPhoto} /></div>
          <button onClick={submit} disabled={busy} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0B57D0] font-semibold text-white disabled:opacity-60">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />}Payer {value > 0 ? fcfa(value) : ''}
          </button>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

