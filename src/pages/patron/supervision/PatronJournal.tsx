// S3 · Journal de l'équipe · S4 · À surveiller
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Banknote, ClipboardList, Loader2, Receipt, Search, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { dayLabel, sGet, type FeedItem, type WatchItem } from '@/lib/supervision';
import { Card } from '../PatronLayout';
import { TopBar } from '../PatronAchats';
import { Chips, Feed, Spinner } from './ui';

type Group = 'all' | 'ventes' | 'depenses' | 'stock' | 'presence';

export default function PatronJournal() {
  const [sp] = useSearchParams();
  const [text, setText] = useState(sp.get('q') || '');
  const [group, setGroup] = useState<Group>('all');
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setItems(null);
      const qs = new URLSearchParams();
      if (group !== 'all') qs.set('group', group);
      if (text.trim()) qs.set('q', text.trim());
      sGet<{ items: FeedItem[]; next: string | null }>(`/journal?${qs}`)
        .then((r) => { if (live) { setItems(r.items); setNext(r.next); } })
        .catch((e) => toast.error(errMsg(e)));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [group, text]);

  const loadMore = async () => {
    if (!next) return;
    setMore(true);
    const qs = new URLSearchParams({ before: next });
    if (group !== 'all') qs.set('group', group);
    if (text.trim()) qs.set('q', text.trim());
    try {
      const r = await sGet<{ items: FeedItem[]; next: string | null }>(`/journal?${qs}`);
      setItems((cur) => [...(cur || []), ...r.items.filter((i) => !(cur || []).some((c) => c.id === i.id))]);
      setNext(r.next);
    } catch (e) { toast.error(errMsg(e)); } finally { setMore(false); }
  };

  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Journal de l'équipe" back="/patron/equipe" />
      <label className="flex items-center gap-2.5 rounded-xl border border-[#E4E7EC] bg-white px-3.5 py-3">
        <Search className="h-5 w-5 shrink-0 text-[#5B6472]" />
        <input value={text} onChange={(e) => setText(e.target.value)} type="search" placeholder="Employé, client, produit…" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
      </label>
      <Chips<Group> value={group} onChange={setGroup} options={[['all', 'Tous'], ['ventes', 'Ventes'], ['depenses', 'Dépenses'], ['stock', 'Stock'], ['presence', 'Présence']]} />
      {!items ? <Spinner /> : items.length === 0 ? <Card className="items-center py-8 text-center text-sm text-[#5B6472]">Rien ne correspond.</Card> : (
        <Card className="gap-0">
          <Feed items={items} withWho groupByDay />
          {next && (
            <button onClick={loadMore} disabled={more} className="mt-2 flex h-11 items-center justify-center gap-2 rounded-xl border border-[#E4E7EC] text-sm font-semibold text-[#0B57D0]">
              {more && <Loader2 className="h-4 w-4 animate-spin" />}Plus ancien
            </button>
          )}
        </Card>
      )}
    </div>
  );
}

// ─── S4 · À surveiller ──────────────────────────────────────────────────────
const LOOK = {
  no_receipt: { icon: Receipt, cls: 'bg-[#FEE4E2] text-[#B42318]' },
  cash: { icon: Banknote, cls: 'bg-[#FEF0E6] text-[#C2410C]' },
  absence: { icon: UserX, cls: 'bg-[#FEE4E2] text-[#B42318]' },
  inventory: { icon: ClipboardList, cls: 'bg-[#CCFBEF] text-[#0F766E]' },
};
export function PatronSurveiller() {
  const [rows, setRows] = useState<WatchItem[] | null>(null);
  useEffect(() => { sGet<WatchItem[]>('/watch').then(setRows).catch((e) => { toast.error(errMsg(e)); setRows([]); }); }, []);
  const isToday = (w: WatchItem) => w.kind === 'absence' || w.kind === 'cash' || dayLabel(w.at) === "Aujourd'hui";
  const today = (rows || []).filter(isToday);
  const earlier = (rows || []).filter((w) => !isToday(w));
  const card = (w: WatchItem) => {
    const L = LOOK[w.kind];
    const btn = 'flex h-12 items-center justify-center rounded-xl border-[1.5px] border-[#0B57D0] text-[15px] font-semibold text-[#0B57D0] no-underline';
    return (
      <Card key={w.id} className="gap-3">
        <div className="flex gap-3">
          <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', L.cls)}><L.icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1"><p className="m-0 text-[17px] font-bold">{w.title}</p><p className="m-0 text-sm text-[#5B6472]">{w.body}</p></div>
        </div>
        {w.action.tel ? <a href={`tel:${w.action.tel}`} className={btn}>{w.action.label}</a> : w.action.to ? <Link to={w.action.to} className={btn}>{w.action.label}</Link> : null}
      </Card>
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <TopBar title="À surveiller" back="/patron/equipe" />
      <p className="m-0 text-sm text-[#5B6472]">Ce que l'application a repéré. Rien n'est bloqué, c'est à vous de voir.</p>
      {!rows ? <Spinner /> : rows.length === 0 ? <Card className="items-center py-8 text-center text-sm text-[#5B6472]">Rien à signaler.</Card> : (
        <>
          {today.map(card)}
          {earlier.length > 0 && <h2 className="m-0 mt-2 text-[15px] font-bold">Plus tôt cette semaine</h2>}
          {earlier.map(card)}
        </>
      )}
    </div>
  );
}
