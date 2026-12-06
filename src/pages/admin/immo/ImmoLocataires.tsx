import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2, MessageCircle, Pencil, Phone, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { fcfa, immoGet, immoSend, LEASE_STATUS, type Tenant, errMsg } from '@/lib/immo';
import { Avatar, Empty, ImmoHeader, Pill, StatusPill } from '@/components/immo/ImmoUi';
import { Field } from './ImmoBiens';

export type TenantForm = {
  id?: string; full_name: string; phone: string; phone2: string; email: string; id_type: string; id_number: string;
  address: string; profession: string; employer: string; guarantor_name: string; guarantor_phone: string;
  emergency_contact: string; whatsapp_opt_in: boolean; notes: string;
};
export const emptyTenant: TenantForm = {
  full_name: '', phone: '', phone2: '', email: '', id_type: 'CNI', id_number: '', address: '', profession: '', employer: '',
  guarantor_name: '', guarantor_phone: '', emergency_contact: '', whatsapp_opt_in: true, notes: '',
};
const waLink = (phone: string) => {
  let d = phone.replace(/\D/g, '');
  if (d.length === 9) d = `221${d}`;
  return `https://wa.me/${d}`;
};

export default function ImmoLocataires() {
  const [rows, setRows] = useState<Tenant[] | null>(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState<TenantForm | null>(null);

  const load = useCallback(() => {
    immoGet<Tenant[]>('/tenants').then(setRows).catch((e) => { toast.error(errMsg(e)); setRows([]); });
  }, []);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || []).filter((t) => !s || [t.full_name, t.phone, t.unit_ref, t.property_name].some((v) => v?.toLowerCase().includes(s)));
  }, [rows, q]);
  const late = (rows || []).filter((t) => Number(t.balance_due) > 0);

  const remove = async (t: Tenant) => {
    if (!window.confirm(`Supprimer le locataire ${t.full_name} ?`)) return;
    try { await immoSend('DELETE', `/tenants/${t.id}`); toast.success('Locataire supprimé'); load(); } catch (e: unknown) { toast.error(errMsg(e)); }
  };

  return (
    <div>
      <ImmoHeader
        title="Locataires"
        subtitle={rows ? `${rows.length} locataire(s) · ${late.length} en retard · ${fcfa(late.reduce((s, t) => s + Number(t.balance_due), 0))} dus` : undefined}
        actions={<Button onClick={() => setForm({ ...emptyTenant })}><Plus className="mr-2 h-4 w-4" />Nouveau locataire</Button>}
      />
      <div className="mb-4 relative max-w-sm">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
        <Input className="pl-9" placeholder="Rechercher (nom, téléphone, lot)" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {!rows ? <Skeleton className="h-64 rounded-xl" /> : rows.length === 0 ? (
        <Empty title="Aucun locataire" text="Ajoutez vos locataires avec leur numéro WhatsApp : c'est là qu'ils recevront factures et reçus."
          action={<Button onClick={() => setForm({ ...emptyTenant })}><Plus className="mr-2 h-4 w-4" />Ajouter un locataire</Button>} />
      ) : (
        <div className="rounded-xl border bg-white shadow-sm overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Locataire</TableHead><TableHead>Téléphone</TableHead><TableHead>Lot</TableHead>
                <TableHead>Bail</TableHead><TableHead className="text-right">Solde dû</TableHead><TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar name={t.full_name} />
                      <div>
                        <p className="font-medium text-gray-900">{t.full_name}</p>
                        <p className="text-xs text-gray-500">{[t.profession, t.id_number && `${t.id_type} ${t.id_number}`].filter(Boolean).join(' · ') || '—'}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {t.phone}
                    {!t.whatsapp_opt_in && <Pill tone="gray" className="ml-2">sans WhatsApp</Pill>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{t.unit_ref ? `${t.unit_ref} · ${t.property_name}` : '—'}</TableCell>
                  <TableCell>{t.lease_id ? <Link to={`/admin/immobilier/baux/${t.lease_id}`}><StatusPill map={LEASE_STATUS} value={t.lease_status} /></Link> : '—'}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {Number(t.balance_due) > 0 ? (
                      <span className="font-semibold text-red-600">{fcfa(t.balance_due)} <span className="block text-xs font-normal">{t.days_late} j de retard</span></span>
                    ) : <Pill tone="green">À jour</Pill>}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <a href={`tel:${t.phone}`}><Button size="icon" variant="ghost" title="Appeler"><Phone className="h-4 w-4" /></Button></a>
                    <a href={waLink(t.phone)} target="_blank" rel="noreferrer"><Button size="icon" variant="ghost" title="WhatsApp"><MessageCircle className="h-4 w-4 text-emerald-600" /></Button></a>
                    <Button size="icon" variant="ghost" title="Modifier" onClick={() => setForm(toForm(t))}><Pencil className="h-4 w-4" /></Button>
                    {!t.lease_id || !['ACTIF', 'PREAVIS', 'EN_PAUSE', 'BROUILLON'].includes(t.lease_status || '') ? (
                      <Button size="icon" variant="ghost" title="Supprimer" className="text-red-600" onClick={() => remove(t)}><Trash2 className="h-4 w-4" /></Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <TenantDialog form={form} setForm={setForm} onSaved={() => load()} />
    </div>
  );
}

const toForm = (t: Tenant): TenantForm => ({
  id: t.id, full_name: t.full_name, phone: t.phone, phone2: t.phone2 || '', email: t.email || '', id_type: t.id_type || 'CNI',
  id_number: t.id_number || '', address: t.address || '', profession: t.profession || '', employer: t.employer || '',
  guarantor_name: t.guarantor_name || '', guarantor_phone: t.guarantor_phone || '', emergency_contact: t.emergency_contact || '',
  whatsapp_opt_in: t.whatsapp_opt_in, notes: t.notes || '',
});

// Fiche locataire (création / modification), réutilisée par l'assistant « Nouveau bail »
export function TenantDialog({ form, setForm, onSaved }: {
  form: TenantForm | null; setForm: (f: TenantForm | null) => void; onSaved: (t: Tenant) => void;
}) {
  const [busy, setBusy] = useState(false);
  const set = (k: keyof TenantForm, v: string | boolean) => form && setForm({ ...form, [k]: v });
  const save = async () => {
    if (!form) return;
    if (!form.full_name.trim()) return toast.error('Nom obligatoire');
    if (form.phone.replace(/\D/g, '').length < 9) return toast.error('Numéro WhatsApp invalide');
    setBusy(true);
    try {
      const t = await immoSend<Tenant>(form.id ? 'PUT' : 'POST', form.id ? `/tenants/${form.id}` : '/tenants', form);
      toast.success('Locataire enregistré');
      setForm(null);
      onSaved(t);
    } catch (e: unknown) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{form?.id ? `Modifier ${form.full_name}` : 'Nouveau locataire'}</DialogTitle></DialogHeader>
        {form && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nom et prénom *"><Input value={form.full_name} onChange={(e) => set('full_name', e.target.value)} /></Field>
            <Field label="Téléphone WhatsApp *"><Input value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+221 77 000 00 00" /></Field>
            <Field label="Autre téléphone"><Input value={form.phone2} onChange={(e) => set('phone2', e.target.value)} /></Field>
            <Field label="E-mail"><Input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
            <Field label="Pièce d'identité">
              <Select value={form.id_type} onValueChange={(v) => set('id_type', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="CNI">CNI</SelectItem><SelectItem value="PASSEPORT">Passeport</SelectItem>
                  <SelectItem value="CARTE_CONSULAIRE">Carte consulaire</SelectItem><SelectItem value="AUTRE">Autre</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="N° de la pièce"><Input value={form.id_number} onChange={(e) => set('id_number', e.target.value)} /></Field>
            <Field label="Profession"><Input value={form.profession} onChange={(e) => set('profession', e.target.value)} /></Field>
            <Field label="Employeur"><Input value={form.employer} onChange={(e) => set('employer', e.target.value)} /></Field>
            <div className="sm:col-span-2"><Field label="Adresse (si différente du lot)"><Input value={form.address} onChange={(e) => set('address', e.target.value)} /></Field></div>
            <Field label="Garant : nom"><Input value={form.guarantor_name} onChange={(e) => set('guarantor_name', e.target.value)} /></Field>
            <Field label="Garant : téléphone"><Input value={form.guarantor_phone} onChange={(e) => set('guarantor_phone', e.target.value)} /></Field>
            <div className="sm:col-span-2"><Field label="Contact d'urgence"><Input value={form.emergency_contact} onChange={(e) => set('emergency_contact', e.target.value)} /></Field></div>
            <div className="sm:col-span-2"><Field label="Notes"><Textarea rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field></div>
            <label className="flex items-center gap-3 rounded-lg border p-3 sm:col-span-2">
              <Switch checked={form.whatsapp_opt_in} onCheckedChange={(v) => set('whatsapp_opt_in', v)} />
              <span className="text-sm text-gray-700">Envoyer automatiquement factures, reçus et relances sur WhatsApp</span>
            </label>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => setForm(null)}>Annuler</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
