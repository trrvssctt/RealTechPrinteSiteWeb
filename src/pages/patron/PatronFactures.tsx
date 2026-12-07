import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { FileDown, Loader2, Minus, Plus, Search, Trash2, UserRound, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiFetch } from '@/lib/api';
import { dateFr, errMsg, fcfa, num } from '@/lib/immo';
import { downloadInvoicePdf, fetchInvoice, fetchInvoices } from '@/lib/invoicePdf';
import { INVOICE_TYPE_LABELS, type Invoice, type InvoiceType } from '@/lib/invoiceTemplate';
import { Card, Muted, PageTitle } from './PatronLayout';

const TYPE_TONE: Record<InvoiceType, string> = {
  proforma: 'bg-[#EDE9FE] text-[#6D28D9]', acompte: 'bg-[#FFEDD5] text-[#C2410C]', definitive: 'bg-[#DCFCE7] text-[#15803D]',
};

// ─── Factures et proformas (RealTech) : liste et export PDF ──────────────────
export default function PatronFactures() {
  const [list, setList] = useState<Invoice[] | null>(null);
  const [type, setType] = useState<'' | InvoiceType>('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => { fetchInvoices().then(setList).catch((e) => { toast.error(errMsg(e)); setList([]); }); }, []);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (list || []).filter((i) => (!type || i.invoice_type === type)
      && (!s || [i.invoice_number, i.client?.name, i.client?.phone].some((v) => v?.toLowerCase().includes(s)))).slice(0, 100);
  }, [list, type, q]);

  // PDF généré sur le téléphone, puis proposé au partage (WhatsApp…)
  const exportPdf = async (id: string) => {
    setBusy(id);
    try { await downloadInvoicePdf(await fetchInvoice(id)); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title="Factures et proformas" subtitle="RealTech · touchez une facture pour l'exporter" />
      <Link to="/patron/factures/proforma" className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0B57D0] font-semibold text-white no-underline">
        <Plus className="h-4 w-4" />Nouveau proforma
      </Link>
      <div className="flex items-center gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3">
        <Search className="h-4 w-4 text-[#5B6472]" />
        <input className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none" placeholder="N°, client, téléphone" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {([['', 'Toutes'], ['proforma', 'Proformas'], ['acompte', 'Acomptes'], ['definitive', 'Définitives']] as const).map(([k, l]) => (
          <button key={k || 'all'} onClick={() => setType(k)} className={cn('shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold', type === k ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#E4E7EC] bg-white text-[#344054]')}>{l}</button>
        ))}
      </div>
      {!list ? <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div> : (
        <Card className="gap-0 p-0">
          {shown.map((i) => (
            <button key={i.id} disabled={busy === i.id} onClick={() => exportPdf(i.id)}
              className={cn('flex w-full items-center gap-3 border-b border-[#F2F4F7] px-4 py-3 text-left last:border-0', i.status === 'cancelled' && 'opacity-60')}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold">{i.client?.name || i.client?.phone || 'Client'}</span>
                  <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold', TYPE_TONE[i.invoice_type])}>{INVOICE_TYPE_LABELS[i.invoice_type]}</span>
                </div>
                <Muted>{i.invoice_number} · {dateFr(i.issued_at)}{i.status === 'cancelled' ? ' · annulée' : i.status === 'converted' ? ' · convertie en commande' : ''}</Muted>
              </div>
              <span className="text-sm font-bold">{num(i.total_amount)}</span>
              {busy === i.id ? <Loader2 className="h-4 w-4 animate-spin text-[#0B57D0]" /> : <FileDown className="h-4 w-4 text-[#0B57D0]" />}
            </button>
          ))}
          {shown.length === 0 && <p className="p-4 text-sm text-[#5B6472]">Aucune facture.</p>}
        </Card>
      )}
    </div>
  );
}

// ─── Nouveau proforma ────────────────────────────────────────────────────────
type CatalogItem = { kind: 'product' | 'service'; id: string; name: string; price: number; purchase_price: number; extra: string };
type Line = { key: string; product_id?: string; service_id?: string; name: string; quantity: number; unit_price: number; purchase_price: number };
type Client = { id: string; full_name: string; phone: string | null; email: string | null };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (path: string): Promise<{ data?: any[] }> => apiFetch(path).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));

export function PatronProforma() {
  const nav = useNavigate();
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [client, setClient] = useState<Client | null>(null);
  const [free, setFree] = useState({ name: '', phone: '' });
  const [clientQ, setClientQ] = useState('');
  const [itemQ, setItemQ] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      json('/api/products/all?limit=1000').then((p) => (p.data ? p : json('/api/products?limit=1000'))),
      json('/api/admin/services?limit=1000'),
      json('/api/admin/clients?limit=1000'),
    ]).then(([p, s, c]) => {
      setCatalog([
        ...((p.data || []) as any[]).filter((x) => x.is_active !== false).map((x) => ({ kind: 'product' as const, id: x.id, name: x.name, price: Number(x.price || 0), purchase_price: Number(x.purchase_price || 0), extra: `Stock : ${x.stock ?? '—'}` })),
        ...((s.data || []) as any[]).map((x) => ({ kind: 'service' as const, id: x.id, name: x.name, price: Number(x.price || 0), purchase_price: Number(x.purchase_price || 0), extra: 'Service' })),
      ]);
      setClients(c.data || []);
    });
  }, []);

  const itemResults = useMemo(() => {
    const s = itemQ.trim().toLowerCase();
    return s ? catalog.filter((x) => x.name.toLowerCase().includes(s)).slice(0, 8) : [];
  }, [itemQ, catalog]);
  const clientResults = useMemo(() => {
    const s = clientQ.trim().toLowerCase();
    return s ? clients.filter((c) => (c.full_name || '').toLowerCase().includes(s) || (c.phone || '').includes(s)).slice(0, 6) : [];
  }, [clientQ, clients]);

  const add = (r: CatalogItem) => {
    setLines((prev) => {
      const ex = prev.find((l) => (r.kind === 'product' ? l.product_id : l.service_id) === r.id);
      if (ex) return prev.map((l) => (l === ex ? { ...l, quantity: l.quantity + 1 } : l));
      return [...prev, { key: `${r.kind}-${r.id}`, ...(r.kind === 'product' ? { product_id: r.id } : { service_id: r.id }), name: r.name, quantity: 1, unit_price: r.price, purchase_price: r.purchase_price }];
    });
    setItemQ('');
  };
  const addFree = () => setLines((p) => [...p, { key: `free-${Date.now()}`, name: itemQ.trim(), quantity: 1, unit_price: 0, purchase_price: 0 }]);
  const upd = (key: string, patch: Partial<Line>) => setLines((p) => p.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const subtotal = lines.reduce((s, l) => s + l.quantity * l.unit_price, 0);
  const disc = Math.min(Number(discount) || 0, subtotal);
  const total = subtotal - disc;

  const save = async () => {
    if (!lines.length) return toast.error('Ajoutez au moins un article');
    if (lines.some((l) => !l.product_id && !l.service_id && !l.name.trim())) return toast.error('Chaque ligne libre doit avoir une désignation');
    if (!client && !free.name.trim() && !free.phone.trim()) return toast.error('Choisissez un client ou saisissez son nom / téléphone');
    setBusy(true);
    try {
      const r = await apiFetch('/api/admin/invoices/proforma', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: client?.id, client: client ? undefined : { ...free, email: '', address: '' },
          items: lines.map((l) => ({ product_id: l.product_id, service_id: l.service_id, name: l.name, quantity: l.quantity, unit_price: l.unit_price, purchase_price: l.purchase_price })),
          discount: disc, notes: notes.trim() || null,
        }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || `Erreur ${r.status}`);
      toast.success(`Proforma ${body.data.invoice_number} créé`);
      await downloadInvoicePdf(body.data).catch((e) => toast.error(`PDF : ${errMsg(e)}`));
      nav('/patron/factures', { replace: true });
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const input = 'h-11 w-full min-w-0 rounded-xl border border-[#D0D5DD] bg-white px-3 text-[15px]';
  return (
    <div className="flex flex-col gap-3 pb-4">
      <PageTitle title="Nouveau proforma" subtitle="RealTech · le PDF s'ouvre pour être partagé" />

      <Card>
        <span className="text-sm font-semibold">Client</span>
        {client ? (
          <div className="flex items-center gap-3 rounded-xl bg-[#EAF1FE] p-3">
            <UserRound className="h-5 w-5 text-[#0B57D0]" />
            <div className="min-w-0 flex-1"><p className="m-0 truncate text-sm font-semibold">{client.full_name}</p><Muted>{client.phone}</Muted></div>
            <button aria-label="Changer de client" onClick={() => setClient(null)}><X className="h-4 w-4" /></button>
          </div>
        ) : (
          <>
            <input className={input} placeholder="Rechercher un client existant" value={clientQ} onChange={(e) => setClientQ(e.target.value)} />
            {clientResults.map((c) => (
              <button key={c.id} onClick={() => { setClient(c); setClientQ(''); }} className="flex items-center justify-between rounded-lg border px-3 py-2 text-left text-sm">
                <span className="font-medium">{c.full_name}</span><Muted>{c.phone}</Muted>
              </button>
            ))}
            <Muted>Ou nouveau client :</Muted>
            <div className="grid grid-cols-2 gap-2">
              <input className={input} placeholder="Nom" value={free.name} onChange={(e) => setFree({ ...free, name: e.target.value })} />
              <input className={input} placeholder="Téléphone" inputMode="tel" value={free.phone} onChange={(e) => setFree({ ...free, phone: e.target.value })} />
            </div>
          </>
        )}
      </Card>

      <Card>
        <span className="text-sm font-semibold">Articles</span>
        <input className={input} placeholder="Produit ou service…" value={itemQ} onChange={(e) => setItemQ(e.target.value)} />
        {itemResults.map((r) => (
          <button key={`${r.kind}-${r.id}`} onClick={() => add(r)} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm">
            <span className="min-w-0"><span className="block truncate font-medium">{r.name}</span><Muted>{r.extra}</Muted></span><b className="shrink-0">{num(r.price)}</b>
          </button>
        ))}
        <button onClick={addFree} className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-dashed text-sm font-semibold text-[#0B57D0]">
          <Plus className="h-4 w-4" />Ligne libre{itemQ.trim() ? ` « ${itemQ.trim()} »` : ''}
        </button>
        {lines.map((l) => (
          <div key={l.key} className="flex flex-col gap-2 rounded-xl border border-[#E4E7EC] p-3">
            <div className="flex items-center gap-2">
              {l.product_id || l.service_id
                ? <p className="m-0 min-w-0 flex-1 truncate text-sm font-semibold">{l.name}</p>
                : <input className={cn(input, 'h-9 flex-1')} placeholder="Désignation" value={l.name} onChange={(e) => upd(l.key, { name: e.target.value })} />}
              <button aria-label="Retirer" onClick={() => setLines((p) => p.filter((x) => x.key !== l.key))}><Trash2 className="h-4 w-4 text-[#B42318]" /></button>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-lg border">
                <button aria-label="Moins" onClick={() => upd(l.key, { quantity: Math.max(1, l.quantity - 1) })} className="flex h-9 w-9 items-center justify-center"><Minus className="h-4 w-4" /></button>
                <input inputMode="numeric" className="w-10 text-center text-sm font-bold outline-none" value={l.quantity} onChange={(e) => upd(l.key, { quantity: Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1) })} />
                <button aria-label="Plus" onClick={() => upd(l.key, { quantity: l.quantity + 1 })} className="flex h-9 w-9 items-center justify-center"><Plus className="h-4 w-4" /></button>
              </div>
              <span className="text-xs text-[#5B6472]">×</span>
              <input inputMode="numeric" className={cn(input, 'h-9 flex-1')} value={l.unit_price || ''} placeholder="Prix" onChange={(e) => upd(l.key, { unit_price: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
              <b className="w-20 shrink-0 text-right text-sm">{num(l.quantity * l.unit_price)}</b>
            </div>
          </div>
        ))}
      </Card>

      <Card>
        <div className="flex items-center justify-between text-sm"><span>Sous-total</span><b>{fcfa(subtotal)}</b></div>
        <div className="flex items-center justify-between gap-3 text-sm"><span>Remise</span>
          <input inputMode="numeric" className={cn(input, 'h-9 w-32 text-right')} placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/\D/g, ''))} />
        </div>
        <div className="flex items-center justify-between border-t pt-2"><span className="font-semibold">Total</span><span className="text-xl font-bold">{fcfa(total)}</span></div>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (délai, validité…)" className="min-h-[70px] rounded-xl border p-3 text-[15px]" />
      </Card>

      <button disabled={busy} onClick={save} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#15803D] font-semibold text-white disabled:opacity-60">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}Créer et exporter le PDF
      </button>
    </div>
  );
}
