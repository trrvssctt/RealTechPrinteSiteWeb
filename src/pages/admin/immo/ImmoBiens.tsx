import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Building2, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { immoGet, immoSend, num, PROPERTY_TYPES, UNIT_STATUS, UNIT_TYPES, type Property, type Unit, errMsg } from '@/lib/immo';
import { Empty, ImmoHeader, StatusPill } from '@/components/immo/ImmoUi';

type PropForm = { id?: string; name: string; type: string; address: string; city: string; notes: string };
type UnitForm = {
  id?: string; property_id: string; reference: string; type: string; rooms: string; surface: string; floor: string;
  rent_ref: string; charges_ref: string; status: string; status_note: string; notes: string;
};

const emptyProp: PropForm = { name: '', type: 'IMMEUBLE', address: '', city: 'Dakar', notes: '' };
const emptyUnit = (property_id: string): UnitForm => ({
  property_id, reference: '', type: 'APPARTEMENT', rooms: '', surface: '', floor: '', rent_ref: '', charges_ref: '', status: 'LIBRE', status_note: '', notes: '',
});

export default function ImmoBiens() {
  const [props, setProps] = useState<Property[] | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>('ALL');
  const [propForm, setPropForm] = useState<PropForm | null>(null);
  const [unitForm, setUnitForm] = useState<UnitForm | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, u] = await Promise.all([immoGet<Property[]>('/properties'), immoGet<Unit[]>('/units')]);
      setProps(p); setUnits(u);
      setCurrent((c) => (c && p.some((x) => x.id === c) ? c : p[0]?.id || null));
    } catch (e: unknown) {
      toast.error(errMsg(e)); setProps([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const prop = props?.find((p) => p.id === current) || null;
  const propUnits = useMemo(() => units.filter((u) => u.property_id === current), [units, current]);
  const counts = useMemo(() => ({
    OCCUPE: propUnits.filter((u) => u.status === 'OCCUPE').length,
    LIBRE: propUnits.filter((u) => u.status === 'LIBRE').length,
    TRAVAUX: propUnits.filter((u) => u.status === 'TRAVAUX').length,
  }), [propUnits]);
  const shown = filter === 'ALL' ? propUnits : propUnits.filter((u) => u.status === filter);

  const saveProp = async () => {
    if (!propForm?.name.trim()) return toast.error('Nom du bien obligatoire');
    setBusy(true);
    try {
      const saved = await immoSend<Property>(propForm.id ? 'PUT' : 'POST', propForm.id ? `/properties/${propForm.id}` : '/properties', propForm);
      toast.success('Bien enregistré');
      setPropForm(null);
      await load();
      setCurrent(saved.id);
    } catch (e: unknown) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const saveUnit = async () => {
    if (!unitForm?.reference.trim()) return toast.error('Référence du lot obligatoire');
    setBusy(true);
    try {
      await immoSend(unitForm.id ? 'PUT' : 'POST', unitForm.id ? `/units/${unitForm.id}` : '/units', unitForm);
      toast.success('Lot enregistré');
      setUnitForm(null);
      load();
    } catch (e: unknown) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const remove = async (kind: 'properties' | 'units', id: string, label: string) => {
    if (!window.confirm(`Supprimer ${label} ?`)) return;
    try {
      await immoSend('DELETE', `/${kind}/${id}`);
      toast.success('Supprimé');
      load();
    } catch (e: unknown) { toast.error(errMsg(e)); }
  };

  return (
    <div>
      <ImmoHeader
        title="Biens et lots"
        subtitle={props ? `${props.length} bien(s) · ${units.length} lot(s)` : undefined}
        actions={<Button onClick={() => setPropForm({ ...emptyProp })}><Plus className="mr-2 h-4 w-4" />Nouveau bien</Button>}
      />

      {!props ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : props.length === 0 ? (
        <Empty title="Aucun bien enregistré" text="Commencez par créer un bien (cité, immeuble, villa), puis ajoutez ses lots."
          action={<Button onClick={() => setPropForm({ ...emptyProp })}><Plus className="mr-2 h-4 w-4" />Créer un bien</Button>} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          <div className="space-y-2">
            {props.map((p) => (
              <button key={p.id} onClick={() => { setCurrent(p.id); setFilter('ALL'); }}
                className={cn('w-full rounded-xl border bg-white p-4 text-left shadow-sm transition', current === p.id ? 'border-blue-500 ring-1 ring-blue-500' : 'hover:border-gray-300')}>
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-amber-700" />
                  <span className="font-semibold text-gray-900">{p.name}</span>
                </div>
                <p className="mt-1 text-xs text-gray-500">{PROPERTY_TYPES[p.type]} · {p.address || p.city}</p>
                <p className="mt-2 text-sm text-gray-700">{p.occupied} / {p.units} occupé(s)</p>
              </button>
            ))}
          </div>

          {prop && (
            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">{prop.name}</h2>
                  <p className="text-sm text-gray-500">{[PROPERTY_TYPES[prop.type], prop.address, prop.city].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setPropForm({ id: prop.id, name: prop.name, type: prop.type, address: prop.address || '', city: prop.city || '', notes: prop.notes || '' })}><Pencil className="mr-1 h-4 w-4" />Modifier</Button>
                  <Button size="sm" variant="ghost" className="text-red-600" onClick={() => remove('properties', prop.id, `le bien « ${prop.name} » et ses lots`)}><Trash2 className="h-4 w-4" /></Button>
                  <Button size="sm" onClick={() => setUnitForm(emptyUnit(prop.id))}><Plus className="mr-1 h-4 w-4" />Nouveau lot</Button>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {([['ALL', `Tous · ${propUnits.length}`], ['OCCUPE', `Occupé · ${counts.OCCUPE}`], ['LIBRE', `Libre · ${counts.LIBRE}`], ['TRAVAUX', `Travaux · ${counts.TRAVAUX}`]] as const).map(([k, label]) => (
                  <button key={k} onClick={() => setFilter(k)} className={cn('rounded-full border px-3 py-1 text-sm', filter === k ? 'border-blue-600 bg-blue-50 text-blue-700' : 'text-gray-600')}>{label}</button>
                ))}
              </div>

              {shown.length === 0 ? (
                <p className="py-10 text-center text-sm text-gray-500">Aucun lot{filter !== 'ALL' ? ' dans ce statut' : ' : ajoutez le premier lot de ce bien'}.</p>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {shown.map((u) => (
                    <div key={u.id} className="rounded-xl border p-4">
                      <div className="flex items-start justify-between">
                        <span className="text-xl font-bold text-gray-900">{u.reference}</span>
                        <StatusPill map={UNIT_STATUS} value={u.status} />
                      </div>
                      <p className="mt-1 text-sm text-gray-500">
                        {UNIT_TYPES[u.type]}{u.rooms != null ? ` · ${u.rooms} pièce(s)` : ''}{u.surface ? ` · ${num(u.surface)} m²` : ''}
                      </p>
                      <p className="mt-2 text-lg font-semibold tabular-nums">{num(u.lease_rent || u.rent_ref)} <span className="text-sm font-normal text-gray-500">FCFA / mois</span></p>
                      <p className="mt-1 truncate text-sm text-gray-600">
                        {u.tenant_name ? <Link to={`/admin/immobilier/baux/${u.lease_id}`} className="text-blue-700 hover:underline">{u.tenant_name}</Link> : (u.status_note || '—')}
                      </p>
                      <div className="mt-3 flex justify-end gap-1">
                        {!u.lease_id && u.status !== 'TRAVAUX' && (
                          <Link to={`/admin/immobilier/baux?nouveau=1&lot=${u.id}`}><Button size="sm" variant="outline">Louer</Button></Link>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => setUnitForm({
                          id: u.id, property_id: u.property_id, reference: u.reference, type: u.type, rooms: u.rooms?.toString() || '',
                          surface: u.surface || '', floor: u.floor || '', rent_ref: String(Math.round(Number(u.rent_ref))), charges_ref: String(Math.round(Number(u.charges_ref))),
                          status: u.status, status_note: u.status_note || '', notes: u.notes || '',
                        })}><Pencil className="h-4 w-4" /></Button>
                        {!u.lease_id && <Button size="sm" variant="ghost" className="text-red-600" onClick={() => remove('units', u.id, `le lot ${u.reference}`)}><Trash2 className="h-4 w-4" /></Button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Bien */}
      <Dialog open={!!propForm} onOpenChange={(o) => !o && setPropForm(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{propForm?.id ? 'Modifier le bien' : 'Nouveau bien'}</DialogTitle></DialogHeader>
          {propForm && (
            <div className="space-y-3">
              <Field label="Nom *"><Input value={propForm.name} onChange={(e) => setPropForm({ ...propForm, name: e.target.value })} placeholder="Cité Comico 5" /></Field>
              <Field label="Type">
                <Select value={propForm.type} onValueChange={(v) => setPropForm({ ...propForm, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(PROPERTY_TYPES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Adresse"><Input value={propForm.address} onChange={(e) => setPropForm({ ...propForm, address: e.target.value })} placeholder="Bambilor, Comico 5" /></Field>
              <Field label="Ville"><Input value={propForm.city} onChange={(e) => setPropForm({ ...propForm, city: e.target.value })} /></Field>
              <Field label="Notes"><Textarea rows={2} value={propForm.notes} onChange={(e) => setPropForm({ ...propForm, notes: e.target.value })} /></Field>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPropForm(null)}>Annuler</Button>
            <Button onClick={saveProp} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Lot */}
      <Dialog open={!!unitForm} onOpenChange={(o) => !o && setUnitForm(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{unitForm?.id ? `Modifier le lot ${unitForm.reference}` : 'Nouveau lot'}</DialogTitle></DialogHeader>
          {unitForm && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Référence *"><Input value={unitForm.reference} onChange={(e) => setUnitForm({ ...unitForm, reference: e.target.value })} placeholder="A2" /></Field>
              <Field label="Type">
                <Select value={unitForm.type} onValueChange={(v) => setUnitForm({ ...unitForm, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(UNIT_TYPES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Nombre de pièces"><Input inputMode="numeric" value={unitForm.rooms} onChange={(e) => setUnitForm({ ...unitForm, rooms: e.target.value.replace(/\D/g, '') })} /></Field>
              <Field label="Surface (m²)"><Input inputMode="decimal" value={unitForm.surface} onChange={(e) => setUnitForm({ ...unitForm, surface: e.target.value })} /></Field>
              <Field label="Loyer de référence (FCFA)"><Input inputMode="numeric" value={unitForm.rent_ref} onChange={(e) => setUnitForm({ ...unitForm, rent_ref: e.target.value.replace(/\D/g, '') })} /></Field>
              <Field label="Charges de référence (FCFA)"><Input inputMode="numeric" value={unitForm.charges_ref} onChange={(e) => setUnitForm({ ...unitForm, charges_ref: e.target.value.replace(/\D/g, '') })} /></Field>
              <Field label="Étage"><Input value={unitForm.floor} onChange={(e) => setUnitForm({ ...unitForm, floor: e.target.value })} /></Field>
              <Field label="Statut">
                <Select value={unitForm.status} onValueChange={(v) => setUnitForm({ ...unitForm, status: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LIBRE">Libre</SelectItem>
                    <SelectItem value="TRAVAUX">Travaux</SelectItem>
                    <SelectItem value="RESERVE">Réservé</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <div className="sm:col-span-2"><Field label="Précision (affichée sur la carte)"><Input value={unitForm.status_note} onChange={(e) => setUnitForm({ ...unitForm, status_note: e.target.value })} placeholder="Peinture, fin 15 déc." /></Field></div>
              <p className="text-xs text-gray-500 sm:col-span-2">Le statut « Occupé » est mis automatiquement quand un bail est actif sur ce lot.</p>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setUnitForm(null)}>Annuler</Button>
            <Button onClick={saveUnit} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-gray-600">{label}</Label>
      {children}
    </div>
  );
}
