import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Check, ClipboardList, Download, Loader2, Plus, Search, Truck, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Avatar, Empty, Kpi, Pill, StatusPill } from '@/components/immo/ImmoUi';
import { Field, PageHeader, Segmented } from '@/components/achats/AchatsUi';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import {
  achatsGet, achatsSend, KIND, type AchatsSummary, type Currency, type PaymentTerms, type Supplier, type SupplierKind,
} from '@/lib/achats';
import { cn } from '@/lib/utils';

export type SupplierForm = {
  id?: string; name: string; kind: SupplierKind; company: 'realtech' | 'albouraq' | 'both'; contact_name: string;
  phone: string; phone2: string; email: string; address: string; city: string; country: string; currency: Currency;
  payment_terms: PaymentTerms; deposit_pct: string; credit_days: string; lead_days: string; notes: string;
};
export const emptySupplier: SupplierForm = {
  name: '', kind: 'LOCAL', company: 'realtech', contact_name: '', phone: '', phone2: '', email: '', address: '', city: 'Dakar',
  country: 'Sénégal', currency: 'XOF', payment_terms: 'COMPTANT', deposit_pct: '', credit_days: '', lead_days: '', notes: '',
};
export const toSupplierForm = (s: Supplier): SupplierForm => ({
  id: s.id, name: s.name, kind: s.kind, company: s.company, contact_name: s.contact_name || '', phone: s.phone || '',
  phone2: s.phone2 || '', email: s.email || '', address: s.address || '', city: s.city || '', country: s.country || 'Sénégal',
  currency: s.currency, payment_terms: s.payment_terms, deposit_pct: s.deposit_pct ? String(Number(s.deposit_pct)) : '',
  credit_days: s.credit_days ? String(s.credit_days) : '', lead_days: s.lead_days != null ? String(s.lead_days) : '', notes: s.notes || '',
});
const COUNTRIES = ['Sénégal', 'Chine', 'Mali', 'Côte d\'Ivoire', 'Gambie', 'Mauritanie', 'Guinée', 'France', 'Turquie', 'Dubaï (EAU)', 'Inde', 'Autre'];

function csv(rows: Supplier[]) {
  const head = ['Fournisseur', 'Type', 'Ville', 'Pays', 'Contact', 'Téléphone', 'Produits', 'Bons en cours', 'Solde dû', 'Dernier achat', 'Statut'];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((s) => [s.name, KIND[s.kind][0], s.city, s.country, s.contact_name, s.phone, s.product_count, s.open_orders,
    Math.round(Number(s.balance_due) || 0), s.last_purchase, s.status === 'ARCHIVE' ? 'archivé' : 'actif'].map(esc).join(';'));
  const blob = new Blob([`\uFEFF${[head.map(esc).join(';'), ...lines].join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'fournisseurs.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export default function Fournisseurs() {
  const nav = useNavigate();
  const [rows, setRows] = useState<Supplier[] | null>(null);
  const [sum, setSum] = useState<AchatsSummary | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'ALL' | SupplierKind>('ALL');
  const [country, setCountry] = useState('ALL');
  const [dueOnly, setDueOnly] = useState(false);
  const [state, setState] = useState<'ACTIF' | 'ALL' | 'ARCHIVE'>('ALL');
  const [form, setForm] = useState<SupplierForm | null>(null);

  const load = useCallback(() => {
    achatsGet<Supplier[]>('/suppliers').then(setRows).catch((e) => { toast.error(errMsg(e)); setRows([]); });
    achatsGet<AchatsSummary>('/summary').then(setSum).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const countries = useMemo(() => [...new Set((rows || []).map((s) => s.country).filter(Boolean))].sort(), [rows]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || []).filter((r) =>
      (!s || [r.name, r.contact_name, r.phone, r.phone2, r.city].some((v) => v?.toLowerCase().includes(s)))
      && (kind === 'ALL' || r.kind === kind)
      && (country === 'ALL' || r.country === country)
      && (!dueOnly || Number(r.balance_due) > 0.5)
      && (state === 'ALL' || r.status === state));
  }, [rows, q, kind, country, dueOnly, state]);

  const active = (rows || []).filter((r) => r.status === 'ACTIF').length;
  const archived = (rows || []).length - active;
  const s = sum?.suppliers;
  const late = sum?.late_orders?.[0];

  return (
    <div>
      <PageHeader
        icon={<Truck className="h-6 w-6" />}
        title="Fournisseurs"
        subtitle={rows ? `RealTech Print et Al Bouraq · ${active} actif(s), ${archived} archivé(s)` : undefined}
        actions={<>
          <Button variant="outline" onClick={() => rows && csv(shown)}><Download className="mr-2 h-4 w-4" />Exporter CSV</Button>
          <Button onClick={() => setForm({ ...emptySupplier })}><Plus className="mr-2 h-4 w-4" />Nouveau fournisseur</Button>
        </>}
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Fournisseurs actifs" value={s ? s.active : '—'} icon={<Truck className="h-5 w-5" />} tone="blue"
          sub={s ? [s.local && `${s.local} local(aux)`, s.importateur && `${s.importateur} importateur(s)`, s.etranger && `${s.etranger} étranger(s)`, s.confrere && `${s.confrere} confrère(s)`].filter(Boolean).join(' · ') || '—' : undefined} />
        <Kpi label="Total dû aux fournisseurs" value={sum ? fcfa(sum.due.total) : '—'} tone={sum && sum.due.total > 0 ? 'red' : 'ink'}
          icon={<Wallet className="h-5 w-5" />} sub={sum ? `${sum.due.suppliers} fournisseur(s)` : undefined} />
        <Kpi label="Bons de commande en cours" value={sum ? sum.orders.to_validate + sum.orders.sent + sum.orders.partial : '—'} tone="blue"
          icon={<ClipboardList className="h-5 w-5" />}
          sub={sum ? `${sum.orders.to_validate} à valider · ${sum.orders.sent} envoyé(s) · ${sum.orders.partial} partiel(s)` : undefined} />
        <Kpi label="Livraisons en retard" value={sum ? sum.orders.late : '—'} tone={sum?.orders.late ? 'red' : 'ink'}
          icon={<AlertTriangle className="h-5 w-5" />} sub={late ? `${late.supplier_name} · ${late.days} jour(s)` : 'Aucune'} />
      </div>

      <div className="mb-5 flex flex-wrap gap-2 rounded-xl border bg-white p-3 shadow-sm">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <Input className="pl-9" placeholder="Nom, contact, téléphone…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
          <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Type : tous</SelectItem>
            {Object.entries(KIND).map(([k, [l]]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={country} onValueChange={setCountry}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Pays : tous</SelectItem>
            {countries.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" className={cn(dueOnly && 'border-blue-300 bg-blue-50 text-blue-700')} onClick={() => setDueOnly(!dueOnly)}>
          {dueOnly && <Check className="mr-2 h-4 w-4" />}Avec un solde dû
        </Button>
        <Select value={state} onValueChange={(v) => setState(v as typeof state)}>
          <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Actifs et archivés</SelectItem>
            <SelectItem value="ACTIF">Actifs</SelectItem>
            <SelectItem value="ARCHIVE">Archivés</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {!rows ? <Skeleton className="h-64 rounded-xl" /> : rows.length === 0 ? (
        <Empty title="Aucun fournisseur" text="Ajoutez vos fournisseurs : chaque entrée de stock viendra d'une réception chez l'un d'eux."
          action={<Button onClick={() => setForm({ ...emptySupplier })}><Plus className="mr-2 h-4 w-4" />Ajouter un fournisseur</Button>} />
      ) : (
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-gray-900">Liste des fournisseurs</h2>
            <p className="text-sm text-gray-500">{shown.length} fournisseur(s) · cliquez une ligne pour ouvrir la fiche</p>
          </div>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fournisseur</TableHead><TableHead>Type</TableHead><TableHead>Contact</TableHead>
                  <TableHead className="text-right">Produits</TableHead><TableHead>Commandes</TableHead>
                  <TableHead className="text-right">Solde dû</TableHead><TableHead>Dernier achat</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => nav(`/admin/fournisseurs/${r.id}`)}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar name={r.name} className="bg-none bg-blue-50 text-blue-700" />
                        <div>
                          <p className={cn('font-medium', r.status === 'ARCHIVE' ? 'text-gray-500' : 'text-gray-900')}>{r.name}</p>
                          <p className="text-xs text-gray-500">
                            {[r.country, r.city].filter(Boolean).join(' · ')}
                            {r.company === 'albouraq' && <span className="font-medium text-amber-700"> · Al Bouraq</span>}
                            {r.status === 'ARCHIVE' && ' · archivé'}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell><StatusPill map={KIND} value={r.kind} /></TableCell>
                    <TableCell>
                      <p className="text-gray-900">{r.contact_name || '—'}</p>
                      <p className="text-xs text-gray-500">{r.phone}</p>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.product_count || 0}</TableCell>
                    <TableCell>{r.open_orders ? <Pill tone="blue">{r.open_orders} en cours</Pill> : <span className="text-gray-400">—</span>}</TableCell>
                    <TableCell className={cn('text-right font-semibold tabular-nums whitespace-nowrap', Number(r.balance_due) > 0.5 ? 'text-red-600' : 'text-gray-500 font-normal')}>
                      {Number(r.balance_due) > 0.5 ? fcfa(r.balance_due) : '0'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{dateFr(r.last_purchase)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <SupplierSheet form={form} setForm={setForm} onSaved={(sup) => { load(); if (!form?.id) nav(`/admin/fournisseurs/${sup.id}`); }} />
    </div>
  );
}

// Panneau latéral « Nouveau fournisseur » / « Modifier » (W3)
export function SupplierSheet({ form, setForm, onSaved }: {
  form: SupplierForm | null; setForm: (f: SupplierForm | null) => void; onSaved: (s: Supplier) => void;
}) {
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof SupplierForm>(k: K, v: SupplierForm[K]) => form && setForm({ ...form, [k]: v });
  const save = async () => {
    if (!form) return;
    if (!form.name.trim()) return toast.error('Nom du fournisseur obligatoire');
    if (form.phone.replace(/\D/g, '').length < 8) return toast.error('Téléphone WhatsApp obligatoire');
    setBusy(true);
    try {
      const s = await achatsSend<Supplier>(form.id ? 'PUT' : 'POST', form.id ? `/suppliers/${form.id}` : '/suppliers', form);
      toast.success('Fournisseur enregistré');
      setForm(null);
      onSaved(s);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={!!form} onOpenChange={(o) => !o && setForm(null)}>
      <SheetContent className="flex w-full flex-col p-0 sm:max-w-xl">
        <SheetHeader className="border-b p-6">
          <SheetTitle className="text-xl">{form?.id ? `Modifier ${form.name}` : 'Nouveau fournisseur'}</SheetTitle>
          <p className="text-sm text-gray-500">Les champs marqués * sont obligatoires</p>
        </SheetHeader>
        {form && (
          <div className="flex-1 space-y-4 overflow-y-auto p-6">
            <Field label="Nom du fournisseur *"><Input value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="Type">
              <Segmented value={form.kind} onChange={(v) => set('kind', v)}
                options={[{ value: 'LOCAL', label: 'Local au Sénégal' }, { value: 'IMPORTATEUR', label: 'Importateur' }, { value: 'ETRANGER', label: 'Étranger' }, { value: 'CONFRERE', label: 'Confrère' }]} />
            </Field>
            <Field label="Société">
              <Segmented value={form.company} onChange={(v) => set('company', v)}
                options={[{ value: 'realtech', label: 'RealTech Print' }, { value: 'albouraq', label: 'Al Bouraq' }, { value: 'both', label: 'Les deux' }]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nom du contact"><Input value={form.contact_name} onChange={(e) => set('contact_name', e.target.value)} /></Field>
              <Field label="Téléphone WhatsApp *"><Input value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+221 77 000 00 00" /></Field>
              <Field label="Second téléphone"><Input value={form.phone2} onChange={(e) => set('phone2', e.target.value)} /></Field>
              <Field label="E-mail"><Input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
            </div>
            <Field label="Adresse"><Input value={form.address} onChange={(e) => set('address', e.target.value)} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Ville"><Input value={form.city} onChange={(e) => set('city', e.target.value)} /></Field>
              <Field label="Pays">
                <Select value={COUNTRIES.includes(form.country) ? form.country : 'Autre'} onValueChange={(v) => set('country', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{COUNTRIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            </div>
            <Field label="Devise habituelle">
              <Segmented value={form.currency} onChange={(v) => set('currency', v)}
                options={[{ value: 'XOF', label: 'F CFA' }, { value: 'USD', label: 'Dollar US' }, { value: 'EUR', label: 'Euro' }, { value: 'CNY', label: 'Yuan' }]} />
            </Field>
            <Field label="Conditions de paiement">
              <Segmented value={form.payment_terms} onChange={(v) => set('payment_terms', v)}
                options={[{ value: 'COMPTANT', label: 'Comptant' }, { value: 'ACOMPTE', label: 'Acompte' }, { value: 'CREDIT', label: 'Crédit' }]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              {form.payment_terms === 'ACOMPTE' && (
                <Field label="Acompte demandé (%)"><Input type="number" min={1} max={100} value={form.deposit_pct} onChange={(e) => set('deposit_pct', e.target.value)} /></Field>
              )}
              {form.payment_terms === 'CREDIT' && (
                <Field label="Crédit (jours)">
                  <div className="flex gap-2">
                    <Input type="number" min={1} value={form.credit_days} onChange={(e) => set('credit_days', e.target.value)} />
                    {[30, 60].map((d) => <Button key={d} type="button" variant="outline" size="sm" className="h-10" onClick={() => set('credit_days', String(d))}>{d} j</Button>)}
                  </div>
                </Field>
              )}
              <Field label="Délai de livraison habituel (jours)"><Input type="number" min={0} value={form.lead_days} onChange={(e) => set('lead_days', e.target.value)} /></Field>
            </div>
            <Field label="Notes"><Textarea rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
        )}
        <div className="flex justify-end gap-2 border-t p-4">
          <Button variant="outline" onClick={() => setForm(null)}>Annuler</Button>
          <Button onClick={save} disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Enregistrer le fournisseur</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

