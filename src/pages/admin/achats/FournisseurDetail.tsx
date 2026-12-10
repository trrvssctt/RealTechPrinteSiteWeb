import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Archive, ArchiveRestore, ClipboardList, LineChart, Loader2, MessageCircle, Pencil, Phone, Plus, Star, Trash2, Truck, Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Empty, Kpi, Pill, StatusPill } from '@/components/immo/ImmoUi';
import { Bar, Card, Field, PageHeader } from '@/components/achats/AchatsUi';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import {
  achatsGet, achatsSend, COMPANY_LABEL, CURRENCY_LABEL, inCurrency, KIND, loadCatalog, PAY_LABEL, pct, PO_STATUS, termsText,
  type CatalogProduct, type PoListItem, type Supplier, type SupplierPayment, type SupplierProduct,
} from '@/lib/achats';
import { SupplierSheet, toSupplierForm, type SupplierForm } from './Fournisseurs';

type Detail = Supplier & {
  products: SupplierProduct[]; orders: PoListItem[]; payments: SupplierPayment[];
  stats: { bought_12m: string; order_count: number; real_lead_days: number | null; balance_due: string };
};
const waLink = (phone: string) => {
  let d = phone.replace(/\D/g, '');
  if (d.length === 9) d = `221${d}`;
  return `https://wa.me/${d}`;
};

export default function FournisseurDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [s, setS] = useState<Detail | null>(null);
  const [form, setForm] = useState<SupplierForm | null>(null);
  const [link, setLink] = useState(false);

  const load = useCallback(() => {
    achatsGet<Detail>(`/suppliers/${id}`).then(setS).catch((e) => toast.error(errMsg(e)));
  }, [id]);
  useEffect(load, [load]);

  if (!s) return <Skeleton className="h-96 rounded-xl" />;

  const open = s.orders.filter((o) => ['A_VALIDER', 'ENVOYE', 'PARTIEL'].includes(o.status)).length;
  const settled = s.orders.filter((o) => o.status === 'SOLDE').length;
  const nextDue = s.orders.filter((o) => ['PARTIEL', 'RECU'].includes(o.status) && o.due_date).map((o) => o.due_date!).sort()[0];
  const leadLate = s.stats.real_lead_days != null && s.lead_days != null && s.stats.real_lead_days > s.lead_days;

  const archive = async () => {
    const to = s.status === 'ARCHIVE' ? 'unarchive' : 'archive';
    try { await achatsSend('POST', `/suppliers/${s.id}/${to}`); toast.success(to === 'archive' ? 'Fournisseur archivé' : 'Fournisseur réactivé'); load(); } catch (e) { toast.error(errMsg(e)); }
  };
  const setPrimary = async (sp: SupplierProduct) => {
    try { await achatsSend('POST', `/supplier-products/${sp.id}/primary`); toast.success(`${s.name} devient le fournisseur principal de ${sp.product_name}`); load(); } catch (e) { toast.error(errMsg(e)); }
  };
  const unlink = async (sp: SupplierProduct) => {
    if (!window.confirm(`Retirer ${sp.product_name} des produits de ${s.name} ?`)) return;
    try { await achatsSend('DELETE', `/supplier-products/${sp.id}`); load(); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <div>
      <PageHeader
        back={{ to: '/admin/fournisseurs', label: 'Fournisseurs' }}
        icon={<span className="text-lg font-bold">{s.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>}
        title={s.name}
        badges={s.status === 'ARCHIVE' ? <Pill tone="gray">Archivé</Pill> : undefined}
        subtitle={<span className="inline-flex flex-wrap items-center gap-2"><StatusPill map={KIND} value={s.kind} />
          {[s.country, s.city].filter(Boolean).join(' · ')} · {CURRENCY_LABEL[s.currency]} · {COMPANY_LABEL[s.company]}</span>}
        actions={<>
          {s.phone && <a href={`tel:${s.phone}`}><Button variant="outline"><Phone className="mr-2 h-4 w-4" />Appeler</Button></a>}
          {s.phone && <a href={waLink(s.phone)} target="_blank" rel="noreferrer"><Button variant="outline"><MessageCircle className="mr-2 h-4 w-4" />WhatsApp</Button></a>}
          <Button variant="outline" onClick={() => setForm(toSupplierForm(s))}><Pencil className="mr-2 h-4 w-4" />Modifier</Button>
          {s.status === 'ACTIF' && <Button onClick={() => nav(`/admin/achats/nouveau?supplier=${s.id}`)}><Plus className="mr-2 h-4 w-4" />Nouveau bon de commande</Button>}
        </>}
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Solde dû" value={fcfa(s.stats.balance_due)} tone={Number(s.stats.balance_due) > 0.5 ? 'red' : 'ink'}
          icon={<Wallet className="h-5 w-5" />} sub={nextDue ? `Échéance ${dateFr(nextDue)}` : 'Rien à payer'} />
        <Kpi label="Acheté sur 12 mois" value={fcfa(s.stats.bought_12m)} icon={<LineChart className="h-5 w-5" />} tone="blue"
          sub={`${s.stats.order_count} commande(s)`} />
        <Kpi label="Délai réel moyen" value={s.stats.real_lead_days != null ? `${s.stats.real_lead_days} jours` : '—'} tone={leadLate ? 'orange' : 'ink'}
          icon={<Truck className="h-5 w-5" />} sub={s.lead_days != null ? `Annoncé : ${s.lead_days} jours` : 'Délai annoncé non renseigné'} />
        <Kpi label="Commandes" value={s.orders.length} tone="blue" icon={<ClipboardList className="h-5 w-5" />}
          sub={`${open} en cours · ${settled} soldée(s)`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <Card>
          <Tabs defaultValue="produits">
            <TabsList className="mb-4 flex-wrap">
              <TabsTrigger value="produits">Produits et prix · {s.products.length}</TabsTrigger>
              <TabsTrigger value="bons">Bons de commande · {s.orders.length}</TabsTrigger>
              <TabsTrigger value="paiements">Factures et paiements</TabsTrigger>
            </TabsList>

            <TabsContent value="produits">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-gray-500">
                  Derniers prix d'achat chez ce fournisseur{s.currency !== 'XOF' ? ` (en ${CURRENCY_LABEL[s.currency]})` : ''}. Le coût de revient, frais d'approche compris, est sur chaque fiche produit.
                </p>
                <Button size="sm" variant="outline" onClick={() => setLink(true)}><Plus className="mr-1 h-4 w-4" />Lier un produit</Button>
              </div>
              {s.products.length === 0 ? <Empty title="Aucun produit lié" text="Les produits se lient seuls à la première réception. Vous pouvez aussi les lier ici." /> : (
                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader><TableRow>
                      <TableHead>Produit</TableHead><TableHead>Réf. fournisseur</TableHead><TableHead className="text-right">Dernier prix</TableHead>
                      <TableHead className="text-right">Coût de revient</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Stock</TableHead><TableHead />
                    </TableRow></TableHeader>
                    <TableBody>
                      {s.products.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="font-medium text-gray-900">{p.product_name}</TableCell>
                          <TableCell>{p.supplier_ref ? <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">{p.supplier_ref}</code> : '—'}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">{p.last_price != null ? inCurrency(p.last_price, p.last_currency || 'XOF') : '—'}</TableCell>
                          <TableCell className="text-right tabular-nums whitespace-nowrap text-gray-600">{p.last_cost != null ? fcfa(p.last_cost) : '—'}</TableCell>
                          <TableCell className="whitespace-nowrap">{dateFr(p.last_date)}</TableCell>
                          <TableCell className="text-right tabular-nums">{p.stock ?? '—'}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {p.is_primary ? <Pill tone="amber"><Star className="h-3 w-3 fill-current" />Principal</Pill> : (
                              <Button size="sm" variant="ghost" onClick={() => setPrimary(p)} title="Fournisseur principal de ce produit (réapprovisionnement)"><Star className="mr-1 h-3.5 w-3.5" />Définir principal</Button>
                            )}
                            <Button size="icon" variant="ghost" className="text-red-600" title="Retirer" onClick={() => unlink(p)}><Trash2 className="h-4 w-4" /></Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>

            <TabsContent value="bons">
              {s.orders.length === 0 ? <Empty title="Aucun bon de commande" /> : <PoMiniTable rows={s.orders} />}
            </TabsContent>

            <TabsContent value="paiements">
              {s.payments.length === 0 ? <Empty title="Aucun paiement" text="Les paiements s'enregistrent depuis chaque bon de commande." /> : (
                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader><TableRow>
                      <TableHead>Date</TableHead><TableHead>Bon</TableHead><TableHead>Moyen</TableHead><TableHead>Référence</TableHead>
                      <TableHead className="text-right">Montant</TableHead><TableHead>Par</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {s.payments.map((p) => (
                        <TableRow key={p.id} className={p.status === 'ANNULE' ? 'opacity-60' : ''}>
                          <TableCell className="whitespace-nowrap">{dateFr(p.paid_on)}</TableCell>
                          <TableCell>{p.purchase_order_id ? <Link to={`/admin/achats/${p.purchase_order_id}`} className="font-medium text-blue-700">{p.purchase_order_number}</Link> : '—'}</TableCell>
                          <TableCell>{PAY_LABEL[p.method] || p.method}</TableCell>
                          <TableCell>{p.reference || '—'}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">
                            {p.status === 'ANNULE' ? <span className="line-through">{fcfa(p.amount)}</span> : fcfa(p.amount)}
                            {p.status === 'ANNULE' && <Pill tone="red" className="ml-2">Annulé</Pill>}
                          </TableCell>
                          <TableCell>{p.created_by_name || '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </Card>

        <Card title="Aperçu" right={<button className="text-sm font-medium text-blue-700" onClick={() => setForm(toSupplierForm(s))}>Modifier</button>}>
          <dl className="space-y-2.5 text-sm">
            {[
              ['Contact', s.contact_name], ['WhatsApp', s.phone], ['Second téléphone', s.phone2], ['E-mail', s.email],
              ['Adresse', [s.address, s.city, s.country].filter(Boolean).join(', ')], ['Devise', CURRENCY_LABEL[s.currency]],
              ['Paiement', termsText(s)], ['Délai habituel', s.lead_days != null ? `${s.lead_days} jours` : null],
            ].filter(([, v]) => v).map(([k, v]) => (
              <div key={k as string} className="flex justify-between gap-4">
                <dt className="text-gray-500">{k}</dt><dd className="text-right font-medium text-gray-900">{v}</dd>
              </div>
            ))}
          </dl>
          {s.notes && <div className="mt-4 border-t pt-3"><p className="text-xs font-semibold text-gray-700">Notes</p><p className="mt-1 whitespace-pre-line text-sm text-gray-600">{s.notes}</p></div>}
          <div className="mt-4 border-t pt-3">
            <Button variant="ghost" size="sm" className="text-gray-600" onClick={archive}>
              {s.status === 'ARCHIVE' ? <><ArchiveRestore className="mr-2 h-4 w-4" />Réactiver</> : <><Archive className="mr-2 h-4 w-4" />Archiver</>}
            </Button>
          </div>
        </Card>
      </div>

      <SupplierSheet form={form} setForm={setForm} onSaved={load} />
      <LinkProductDialog open={link} onClose={() => setLink(false)} supplier={s} onSaved={load} />
    </div>
  );
}

export function PoMiniTable({ rows }: { rows: PoListItem[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader><TableRow>
          <TableHead>N°</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Montant</TableHead>
          <TableHead>Reçu</TableHead><TableHead>Payé</TableHead><TableHead>Statut</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.map((o) => (
            <TableRow key={o.id}>
              <TableCell><Link to={`/admin/achats/${o.id}`} className="font-medium text-blue-700">{o.number}</Link></TableCell>
              <TableCell className="whitespace-nowrap">{dateFr(o.order_date)}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">{fcfa(o.total_xof)}</TableCell>
              <TableCell><Bar value={pct(o.qty_received, o.qty_total)} tone="violet" /></TableCell>
              <TableCell><Bar value={pct(Number(o.amount_paid), Number(o.total_xof))} /></TableCell>
              <TableCell><StatusPill map={PO_STATUS} value={o.status} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function LinkProductDialog({ open, onClose, supplier, onSaved }: { open: boolean; onClose: () => void; supplier: Supplier; onSaved: () => void }) {
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [productId, setProductId] = useState('');
  const [ref, setRef] = useState('');
  const [price, setPrice] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open && !catalog.length) loadCatalog().then(setCatalog).catch(() => {}); }, [open, catalog.length]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return catalog.filter((p) => !s || p.name.toLowerCase().includes(s) || p.sku?.toLowerCase().includes(s)).slice(0, 80);
  }, [catalog, q]);
  const save = async () => {
    if (!productId) return toast.error('Choisissez un produit');
    setBusy(true);
    try {
      await achatsSend('POST', '/supplier-products', {
        supplier_id: supplier.id, product_id: productId, supplier_ref: ref, last_price: price || null, last_currency: supplier.currency,
      });
      toast.success('Produit lié');
      setProductId(''); setRef(''); setPrice(''); onClose(); onSaved();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Lier un produit à {supplier.name}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Field label="Rechercher"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom ou référence" /></Field>
          <Field label="Produit *">
            <Select value={productId} onValueChange={setProductId}>
              <SelectTrigger><SelectValue placeholder="Choisir…" /></SelectTrigger>
              <SelectContent>{list.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Réf. chez le fournisseur"><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
            <Field label={`Prix connu (${CURRENCY_LABEL[supplier.currency]})`}><Input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Lier</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

