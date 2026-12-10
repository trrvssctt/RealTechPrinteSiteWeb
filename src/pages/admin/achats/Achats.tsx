import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, CircleCheck, ClipboardList, Download, LineChart, Plus, RefreshCw, Search, Truck, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Empty, Kpi, Pill, StatusPill } from '@/components/immo/ImmoUi';
import { Bar, PageHeader } from '@/components/achats/AchatsUi';
import { dateFr, errMsg, fcfa, num } from '@/lib/immo';
import { achatsGet, COMPANY_LABEL, pct, PO_STATUS, type AchatsSummary, type PoListItem, type PoStatus, type ReorderRow } from '@/lib/achats';
import { cn } from '@/lib/utils';

const TABS: { key: string; label: string; match: (s: PoStatus) => boolean }[] = [
  { key: 'A_VALIDER', label: 'À valider', match: (s) => s === 'A_VALIDER' },
  { key: 'BROUILLON', label: 'Brouillons', match: (s) => s === 'BROUILLON' },
  { key: 'ENVOYE', label: 'Envoyés', match: (s) => s === 'ENVOYE' },
  { key: 'PARTIEL', label: 'Partiellement reçus', match: (s) => s === 'PARTIEL' },
  { key: 'RECU', label: 'Reçus', match: (s) => s === 'RECU' || s === 'SOLDE' },
  { key: 'ALL', label: 'Tous', match: () => true },
];
const PERIODS: Record<string, number | null> = { '1': 1, '3': 3, '12': 12, all: null };

function csv(rows: PoListItem[]) {
  const head = ['N°', 'Fournisseur', 'Société', 'Date', 'Livraison prévue', 'Montant F CFA', 'Reçu %', 'Payé', 'Statut'];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((o) => [o.number, o.supplier_name, COMPANY_LABEL[o.company], o.order_date, o.expected_date,
    Math.round(Number(o.total_xof)), pct(o.qty_received, o.qty_total), Math.round(Number(o.amount_paid)), PO_STATUS[o.status][0]].map(esc).join(';'));
  const blob = new Blob([`\uFEFF${[head.map(esc).join(';'), ...lines].join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'bons-de-commande.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export default function Achats() {
  const nav = useNavigate();
  const [rows, setRows] = useState<PoListItem[] | null>(null);
  const [sum, setSum] = useState<AchatsSummary | null>(null);
  const [reorder, setReorder] = useState(0);
  const [tab, setTab] = useState('ALL');
  const [q, setQ] = useState('');
  const [company, setCompany] = useState('ALL');
  const [supplier, setSupplier] = useState('ALL');
  const [period, setPeriod] = useState('3');

  useEffect(() => {
    achatsGet<PoListItem[]>('/orders').then((r) => {
      setRows(r);
      if (r.some((o) => o.status === 'A_VALIDER')) setTab('A_VALIDER');
    }).catch((e) => { toast.error(errMsg(e)); setRows([]); });
    achatsGet<AchatsSummary>('/summary').then(setSum).catch(() => {});
    achatsGet<ReorderRow[]>('/reorder').then((r) => setReorder(r.length)).catch(() => {});
  }, []);

  const suppliers = useMemo(() => {
    const m = new Map<string, string>();
    (rows || []).forEach((o) => m.set(o.supplier_id, o.supplier_name));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const base = useMemo(() => {
    const months = PERIODS[period];
    const from = months ? new Date(Date.now() - months * 31 * 86400000).toISOString().slice(0, 10) : null;
    const s = q.trim().toLowerCase();
    return (rows || []).filter((o) =>
      (company === 'ALL' || o.company === company)
      && (supplier === 'ALL' || o.supplier_id === supplier)
      // Les bons encore ouverts restent visibles quelle que soit la période
      && (!from || o.order_date >= from || ['A_VALIDER', 'ENVOYE', 'PARTIEL', 'BROUILLON'].includes(o.status))
      && (!s || o.number.toLowerCase().includes(s) || o.supplier_name.toLowerCase().includes(s)));
  }, [rows, company, supplier, period, q]);
  const shown = base.filter((o) => TABS.find((t) => t.key === tab)!.match(o.status));
  const count = (key: string) => base.filter((o) => TABS.find((t) => t.key === key)!.match(o.status)).length;

  const all = rows || [];
  const toValidate = all.filter((o) => o.status === 'A_VALIDER');
  const expected = all.filter((o) => ['ENVOYE', 'PARTIEL'].includes(o.status));
  const month = new Date().toISOString().slice(0, 7);
  const ofMonth = all.filter((o) => o.order_date.startsWith(month) && o.status !== 'ANNULE');
  const monthName = new Date().toLocaleDateString('fr-FR', { month: 'long' });

  return (
    <div>
      <PageHeader
        icon={<ClipboardList className="h-6 w-6" />}
        title="Achats"
        subtitle={`Bons de commande fournisseurs · seuil de validation : ${fcfa(sum?.approval_threshold ?? 1000000)}`}
        actions={<>
          <Button variant="outline" onClick={() => csv(shown)}><Download className="mr-2 h-4 w-4" />Exporter CSV</Button>
          <Button variant="outline" onClick={() => nav('/admin/reapprovisionnement')}><RefreshCw className="mr-2 h-4 w-4" />Réapprovisionnement{reorder ? ` · ${reorder}` : ''}</Button>
          <Button variant="outline" onClick={() => nav('/admin/achats/reception')}><Truck className="mr-2 h-4 w-4" />Réception sans bon</Button>
          <Button onClick={() => nav('/admin/achats/nouveau')}><Plus className="mr-2 h-4 w-4" />Nouveau bon de commande</Button>
        </>}
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="À valider par le patron" value={toValidate.length} tone={toValidate.length ? 'orange' : 'ink'} icon={<CircleCheck className="h-5 w-5" />}
          sub={toValidate.length ? fcfa(toValidate.reduce((s, o) => s + Number(o.total_xof), 0)) : 'Rien en attente'} />
        <Kpi label="Livraisons attendues" value={expected.length} tone="blue" icon={<Truck className="h-5 w-5" />}
          sub={`Dont ${expected.filter((o) => o.is_late).length} en retard`} />
        <Kpi label="Reste à payer sur les bons" value={fcfa(sum?.due.total ?? 0)} tone={sum?.due.total ? 'red' : 'ink'} icon={<Wallet className="h-5 w-5" />}
          sub={`${all.filter((o) => ['PARTIEL', 'RECU'].includes(o.status) && Number(o.received_value) - Number(o.amount_paid) > 0.5).length} bon(s) reçu(s) non soldé(s)`} />
        <Kpi label={`Achats de ${monthName}`} value={fcfa(ofMonth.reduce((s, o) => s + Number(o.total_xof), 0))} icon={<LineChart className="h-5 w-5" />} tone="blue"
          sub={`${ofMonth.length} bon(s), dont ${ofMonth.filter((o) => o.status === 'A_VALIDER').length} à valider`} />
      </div>

      <div className="rounded-xl border bg-white p-4 shadow-sm">
        <div className="mb-4 flex gap-1 overflow-x-auto border-b">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium',
                tab === t.key ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-800')}>
              {t.label} · {count(t.key)}
            </button>
          ))}
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
            <Input className="pl-9" placeholder="N° de bon, fournisseur…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select value={company} onValueChange={setCompany}>
            <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Société : toutes</SelectItem>
              <SelectItem value="realtech">RealTech Print</SelectItem><SelectItem value="albouraq">Al Bouraq</SelectItem>
            </SelectContent>
          </Select>
          <Select value={supplier} onValueChange={setSupplier}>
            <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Fournisseur : tous</SelectItem>
              {suppliers.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="1">Période : dernier mois</SelectItem><SelectItem value="3">Période : 3 derniers mois</SelectItem>
              <SelectItem value="12">Période : 12 derniers mois</SelectItem><SelectItem value="all">Période : tout</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {!rows ? <Skeleton className="h-64 rounded-xl" /> : shown.length === 0 ? (
          <Empty title={rows.length ? 'Aucun bon dans cette vue' : 'Aucun bon de commande'}
            text={rows.length ? undefined : 'Créez un bon pour commander chez un fournisseur. Chaque réception fera entrer le stock avec son origine.'}
            action={!rows.length ? <Button onClick={() => nav('/admin/achats/nouveau')}><Plus className="mr-2 h-4 w-4" />Nouveau bon de commande</Button> : undefined} />
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow>
                <TableHead>N°</TableHead><TableHead>Fournisseur</TableHead><TableHead>Date</TableHead><TableHead>Livraison prévue</TableHead>
                <TableHead className="text-right">Montant (F CFA)</TableHead><TableHead>Reçu</TableHead><TableHead>Payé</TableHead><TableHead>Statut</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {shown.map((o) => {
                  const lateDays = o.is_late && o.expected_date ? Math.round((Date.now() - new Date(`${o.expected_date}T12:00:00Z`).getTime()) / 86400000) : 0;
                  return (
                    <TableRow key={o.id} className="cursor-pointer" onClick={() => nav(`/admin/achats/${o.id}`)}>
                      <TableCell><Link to={`/admin/achats/${o.id}`} className="font-semibold text-blue-700" onClick={(e) => e.stopPropagation()}>{o.number}</Link></TableCell>
                      <TableCell>
                        <p className="font-medium text-gray-900">{o.supplier_name}</p>
                        <p className={cn('text-xs', o.company === 'albouraq' ? 'font-medium text-amber-700' : 'text-gray-500')}>{COMPANY_LABEL[o.company]}</p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{dateFr(o.order_date)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className={cn(o.is_late && 'font-medium text-red-600')}>{dateFr(o.expected_date)}</span>
                        {o.is_late && <Pill tone="red" className="mt-1 flex w-fit"><AlertTriangle className="h-3 w-3" />En retard · {lateDays} j</Pill>}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{num(o.total_xof)}</TableCell>
                      <TableCell><Bar value={pct(o.qty_received, o.qty_total)} tone="violet" /></TableCell>
                      <TableCell><Bar value={pct(Number(o.amount_paid), Number(o.total_xof))} /></TableCell>
                      <TableCell>
                        <StatusPill map={PO_STATUS} value={o.status} />
                        {o.is_payment_late && <Pill tone="red" className="mt-1 flex w-fit">Paiement en retard</Pill>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
