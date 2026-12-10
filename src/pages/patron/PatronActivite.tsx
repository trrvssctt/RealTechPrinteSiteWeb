import { useCallback, useEffect, useState, type ComponentType } from 'react';
import {
  AlertTriangle, Ban, Building2, CheckCheck, ClipboardCheck, FileText, KeyRound, Loader2, Package, Receipt, Send, ShoppingCart, Truck, UserPlus, Wallet, Wrench,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { fcfa } from '@/lib/immo';
import { mGet, mSend, timeAgo, type ActivityEvent, type Company, type FeedPage } from '@/lib/patron';
import { PageTitle, usePatron } from './PatronLayout';

// Icône et couleur par type d'événement
function look(type: string): [ComponentType<{ className?: string }>, string] {
  if (type.endsWith('cancelled') || type.endsWith('deleted') || type === 'depense.rejected') return [Ban, 'bg-[#FEE4E2] text-[#B42318]'];
  if (type === 'achats.delivery_late' || type === 'achats.payment_due' || type === 'achats.stock_out') return [AlertTriangle, 'bg-[#FEE4E2] text-[#B42318]'];
  if (type === 'achats.po_to_validate') return [ClipboardCheck, 'bg-[#FEF0C7] text-[#B54708]'];
  if (type === 'achats.reception') return [Truck, 'bg-[#EDE9FE] text-[#6D28D9]'];
  if (type === 'achats.payment') return [Wallet, 'bg-[#FEE4E2] text-[#B42318]'];
  if (type === 'order.payment' || type === 'immo.payment') return [Wallet, 'bg-[#DCFCE7] text-[#15803D]'];
  if (type.startsWith('order.')) return [ShoppingCart, 'bg-[#DCFCE7] text-[#15803D]'];
  if (type.startsWith('invoice.') || type === 'immo.invoice_issued') return [FileText, 'bg-[#EAF1FE] text-[#0B57D0]'];
  if (type === 'immo.receipt_sent' || type === 'immo.invoice_sent' || type === 'immo.reminder') return [Send, 'bg-[#E0F2FE] text-[#0369A1]'];
  if (type.startsWith('immo.lease')) return [KeyRound, 'bg-[#FBF3E2] text-[#B8892B]'];
  if (type.startsWith('immo.')) return [Building2, 'bg-[#FBF3E2] text-[#B8892B]'];
  if (type.startsWith('product.') || type.startsWith('stock.')) return [Package, 'bg-[#EDE9FE] text-[#6D28D9]'];
  if (type.startsWith('service.')) return [Wrench, 'bg-[#EDE9FE] text-[#6D28D9]'];
  if (type.startsWith('client.')) return [UserPlus, 'bg-[#EAF1FE] text-[#0B57D0]'];
  if (type.startsWith('depense.')) return [Receipt, 'bg-[#FEF0C7] text-[#B54708]'];
  return [FileText, 'bg-[#F2F4F7] text-[#475467]'];
}

export function EventRow({ e }: { e: ActivityEvent }) {
  const [Icon, tone] = look(e.type);
  const negative = e.type.endsWith('cancelled') || e.type.startsWith('depense.') || e.type === 'achats.payment';
  const href = e.entity_type === 'purchase_order' && e.entity_id ? `/patron/achats/bon/${e.entity_id}` : null;
  const row = (
    <div className={cn('flex gap-3 border-t border-[#F2F4F7] px-4 py-3', e.unread && 'bg-[#F5F9FF]')}>
      <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', tone)}><Icon className="h-4 w-4" /></div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="m-0 text-sm font-semibold leading-snug">{e.title}</p>
          {e.amount != null && e.amount !== 0 && (
            <span className={cn('shrink-0 text-sm font-semibold tabular-nums', negative ? 'text-[#B42318]' : 'text-[#101828]')}>{fcfa(e.amount)}</span>
          )}
        </div>
        {e.body && <p className="m-0 mt-0.5 line-clamp-2 text-xs text-[#5B6472]">{e.body}</p>}
        <p className="m-0 mt-0.5 text-[11px] text-[#98A2B3]">
          {e.company === 'albouraq' ? 'Al Bouraq' : 'RealTech'} · {timeAgo(e.created_at)}{e.actor ? ` · ${e.actor}` : ''}
        </p>
      </div>
      {e.unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#0B57D0]" aria-label="Non lu" />}
    </div>
  );
  return href ? <Link to={href} className="block text-[#101828] no-underline">{row}</Link> : row;
}

const FILTERS: { key: string; label: string; company?: Company; type?: string }[] = [
  { key: 'all', label: 'Tout' },
  { key: 'ventes', label: 'Ventes', company: 'realtech', type: 'order.' },
  { key: 'factures', label: 'Factures', company: 'realtech', type: 'invoice.' },
  { key: 'stock', label: 'Stock', company: 'realtech', type: 'stock.' },
  { key: 'produits', label: 'Produits', company: 'realtech', type: 'product.' },
  { key: 'depenses', label: 'Dépenses', company: 'realtech', type: 'depense.' },
  { key: 'achats', label: 'Achats', type: 'achats.' },
  { key: 'immo', label: 'Al Bouraq', company: 'albouraq' },
];

export default function PatronActivite() {
  const { unread, refreshUnread } = usePatron();
  const [filter, setFilter] = useState('all');
  const [items, setItems] = useState<ActivityEvent[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const query = useCallback((before?: number | null) => {
    const f = FILTERS.find((x) => x.key === filter)!;
    const p = new URLSearchParams({ limit: '30' });
    if (f.company) p.set('company', f.company);
    if (f.type) p.set('type', f.type);
    if (before) p.set('before', String(before));
    return mGet<FeedPage>(`/feed?${p}`);
  }, [filter]);

  useEffect(() => {
    setLoading(true);
    query().then((r) => { setItems(r.data); setNext(r.next_before); })
      .catch((e) => toast.error(e.message))
      .finally(() => setLoading(false));
  }, [query]);

  const more = async () => {
    setLoading(true);
    try {
      const r = await query(next);
      setItems((x) => [...x, ...r.data]);
      setNext(r.next_before);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const markAll = async () => {
    await mSend('POST', '/feed/read', {}).catch(() => {});
    setItems((x) => x.map((e) => ({ ...e, unread: false })));
    refreshUnread();
  };

  return (
    <div>
      <PageTitle
        title="Activité"
        subtitle={unread > 0 ? `${unread} non lu${unread > 1 ? 's' : ''}` : 'Tout est lu'}
        right={unread > 0 && (
          <button onClick={markAll} className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B57D0]"><CheckCheck className="h-4 w-4" /> Tout lire</button>
        )}
      />
      <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={cn('whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold',
              filter === f.key ? 'border-[#0B57D0] bg-[#EAF1FE] text-[#0B57D0]' : 'border-[#E4E7EC] bg-white text-[#475467]')}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white [&>*:first-child]:border-t-0">
        {items.map((e) => <EventRow key={e.id} e={e} />)}
        {!loading && items.length === 0 && <p className="p-6 text-center text-sm text-[#5B6472]">Aucun événement.</p>}
        {loading && <div className="flex justify-center p-4"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>}
      </div>
      {next && !loading && (
        <button onClick={more} className="mt-3 w-full rounded-xl border border-[#E4E7EC] bg-white py-2.5 text-sm font-semibold text-[#0B57D0]">Voir plus</button>
      )}
    </div>
  );
}
