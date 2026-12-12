import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Box, CalendarDays, Check, CheckCircle2, ChevronRight, ClipboardList, Clock, Coins, FileWarning, Loader2, Paperclip, Receipt, ShoppingCart, Square, SquareCheck, Trash2, Truck, X } from 'lucide-react';
import { achatsGet, achatsSend, type PoListItem } from '@/lib/achats';
import { apiFetch } from '@/lib/api';
import { payLabel } from '@/lib/patron';
import { cn } from '@/lib/utils';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import { hours, monthLabel, rhGet, rhSend } from '@/lib/rh';
import { describe, type InboxItem } from '@/pages/admin/rh/RhValidations';
import { ReasonDialog } from '@/components/rh/RhUi';
import { Card, Muted, PageTitle, usePatron } from './PatronLayout';

const KINDS = {
  leave: { label: 'Congé', icon: CalendarDays, tone: 'bg-[#EAF1FE] text-[#0B57D0]' },
  justification: { label: 'Justification', icon: FileWarning, tone: 'bg-[#FEE4E2] text-[#B42318]' },
  overtime: { label: 'Heures sup', icon: Clock, tone: 'bg-[#EDE9FE] text-[#6D28D9]' },
  advance: { label: 'Avance', icon: Coins, tone: 'bg-[#FBF3E2] text-[#B8892B]' },
  depense: { label: 'Dépense', icon: Receipt, tone: 'bg-[#F2F4F7] text-[#344054]' },
} as const;

// Demandes des employés (application /equipe) : annulation de vente (M14), suppression de produit (M12), écarts d'inventaire (M13)
interface StaffReq {
  id: string; kind: 'order_cancel' | 'product_delete' | 'inventory'; entity_id: string; reason: string | null; reason_label: string | null;
  created_at: string; requested_by_name: string | null; order_status: string | null; total: number | null; paid: number | null;
  delivery: 'full' | 'partial' | 'none' | null; client_name: string | null; methods: string | null;
  payload: { label?: string; name?: string } | null;
  product?: { id: string; name: string; sku: string | null; image_url: string | null; price: number; stock: number; deleted: boolean; sold_3m: number } | null;
  lines?: { id: string; product_id: string; name: string; expected: number; counted: number; diff: number; value: number; reason_label: string | null }[];
}
async function demandes<T>(path: string, body?: unknown): Promise<T> {
  const r = await apiFetch(`/api/admin/demandes${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j.data as T;
}
const DELIVERY_FR = { full: 'livrée', partial: 'livrée en partie', none: 'non livrée' } as const;

/** Boîte de validation du patron : congés, justifications, heures sup, avances. */
export default function PatronValider() {
  const { refreshPending } = usePatron();
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [reject, setReject] = useState<InboxItem | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pos, setPos] = useState<PoListItem[]>([]);
  const [rejectPo, setRejectPo] = useState<PoListItem | null>(null);
  const [staff, setStaff] = useState<StaffReq[]>([]);
  const [rejectStaff, setRejectStaff] = useState<StaffReq | null>(null);

  const load = useCallback(() => {
    rhGet<InboxItem[]>('/inbox').then(setItems).catch((e) => toast.error(errMsg(e)));
    achatsGet<PoListItem[]>('/orders?status=A_VALIDER').then(setPos).catch(() => setPos([]));
    demandes<StaffReq[]>('').then(setStaff).catch(() => setStaff([]));
    refreshPending();
  }, [refreshPending]);
  useEffect(load, [load]);

  const approve = async (i: InboxItem) => {
    setBusy(i.id);
    try {
      const r = await rhSend<{ notified?: boolean }>('POST', `/requests/${i.kind}/${i.id}/approve`, {});
      toast.success(r.notified ? 'Validé · employé prévenu sur WhatsApp' : 'Validé');
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const validatePo = async (o: PoListItem) => {
    setBusy(o.id);
    try { await achatsSend('POST', `/orders/${o.id}/validate`, {}); toast.success(`${o.number} validé et envoyé au fournisseur`); load(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };

  // Inventaire : écarts décochés = refusés (tous cochés par défaut)
  const [unchecked, setUnchecked] = useState<Record<string, boolean>>({});
  const approveStaff = async (r: StaffReq) => {
    setBusy(r.id);
    const lineIds = r.kind === 'inventory' ? (r.lines || []).filter((l) => !unchecked[l.id]).map((l) => l.id) : undefined;
    if (lineIds && !lineIds.length) { setBusy(null); return setRejectStaff(r); }
    try {
      await demandes(`/${r.id}/approve`, lineIds ? { line_ids: lineIds } : {});
      toast.success(r.kind === 'order_cancel' ? 'Vente annulée' : r.kind === 'product_delete' ? 'Produit supprimé' : `Stock corrigé (${lineIds!.length} écart(s))`);
      load();
    }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  };

  const counts = (items || []).reduce<Record<string, number>>((m, i) => ({ ...m, [i.type]: (m[i.type] || 0) + 1 }), {});
  const shown = (items || []).filter((i) => !filter || i.type === filter);
  const shownPos = !filter || filter === 'achats' ? pos : [];
  const sales = staff.filter((r) => r.kind === 'order_cancel');
  const stock = staff.filter((r) => r.kind !== 'order_cancel');
  const shownStaff = !filter ? staff : filter === 'ventes' ? sales : filter === 'stock' ? stock : [];
  const total = (items?.length || 0) + pos.length + staff.length;

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title="Validations" subtitle={items ? `${total} demande(s) en attente` : undefined} />
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {[['', `Tout · ${total}`], ...(sales.length ? [['ventes', `Ventes · ${sales.length}`]] : []), ...(stock.length ? [['stock', `Stock · ${stock.length}`]] : []), ...(pos.length ? [['achats', `Achats · ${pos.length}`]] : []), ...Object.entries(KINDS).filter(([k]) => counts[k]).map(([k, v]) => [k, `${v.label} · ${counts[k]}`])].map(([k, l]) => (
          <button key={k || 'all'} onClick={() => setFilter(k)}
            className={cn('shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold', filter === k ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#E4E7EC] bg-white text-[#344054]')}>{l}</button>
        ))}
      </div>

      {!items && <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>}
      {items && shown.length === 0 && shownPos.length === 0 && shownStaff.length === 0 && (
        <Card className="items-center py-10 text-center">
          <CheckCircle2 className="h-10 w-10 text-[#15803D]" />
          <p className="m-0 font-semibold">Aucune demande en attente</p>
          <Muted>Tout est à jour. Les nouvelles demandes arriveront ici.</Muted>
          <Link to="/patron" className="text-sm font-semibold text-[#0B57D0] no-underline">Revenir à l'accueil</Link>
        </Card>
      )}

      {shownStaff.map((r) => r.kind === 'product_delete' ? (
        <Card key={r.id} className="gap-3">
          <div className="flex items-start gap-3">
            {r.product?.image_url
              ? <img src={r.product.image_url} alt="" className="h-14 w-14 shrink-0 rounded-xl border border-[#E4E7EC] object-cover" />
              : <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#F2F4F7] text-[#5B6472]"><Box className="h-6 w-6" /></div>}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="m-0 truncate font-semibold">{r.product?.name || r.payload?.name || 'Produit'}</p>
                <span className="shrink-0 rounded-full bg-[#FEE4E2] px-2 py-0.5 text-[11px] font-semibold text-[#B42318]">Suppression</span>
              </div>
              <p className="m-0 text-xs text-[#5B6472]">{r.product ? `${[r.product.sku, fcfa(r.product.price)].filter(Boolean).join(' · ')} · ` : ''}demandé par {r.requested_by_name || 'un employé'} · {dateFr(r.created_at, { day: 'numeric', month: 'short' })}</p>
            </div>
          </div>
          {r.product && (
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F9FAFB] p-3 text-sm">
              <div><p className="m-0 text-lg font-bold">{r.product.stock}</p><Muted>Stock restant</Muted></div>
              <div><p className="m-0 text-lg font-bold">{r.product.sold_3m}</p><Muted>Vendu(s) en 3 mois</Muted></div>
            </div>
          )}
          <p className="m-0 text-sm text-[#344054]">Motif : « {[r.reason_label, r.reason].filter(Boolean).join(' : ')} »</p>
          <Muted>Le produit disparaît du site et de l'application. Son historique de ventes reste.</Muted>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setRejectStaff(r)} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#D0D5DD] bg-white text-sm font-semibold text-[#344054]"><X className="h-4 w-4" />Refuser</button>
            <button onClick={() => approveStaff(r)} disabled={busy === r.id} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#DC2626] text-sm font-semibold text-white disabled:opacity-60">
              {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}Supprimer
            </button>
          </div>
        </Card>
      ) : r.kind === 'inventory' ? (
        <Card key={r.id} className="gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#CCFBEF] text-[#0F766E]"><ClipboardList className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="m-0 truncate font-semibold">{r.payload?.label || r.reason || 'Inventaire'}</p>
                <span className="shrink-0 rounded-full bg-[#CCFBEF] px-2 py-0.5 text-[11px] font-semibold text-[#0F766E]">Inventaire</span>
              </div>
              <p className="m-0 text-xs text-[#5B6472]">Compté par {r.requested_by_name || 'un employé'} · {dateFr(r.created_at, { day: 'numeric', month: 'short' })} · {(r.lines || []).length} gros écart(s)</p>
            </div>
          </div>
          <div className="flex flex-col divide-y divide-[#EAECF0] rounded-xl bg-[#F9FAFB]">
            {(r.lines || []).map((l) => {
              const on = !unchecked[l.id];
              return (
                <button key={l.id} onClick={() => setUnchecked((m) => ({ ...m, [l.id]: on }))} className="flex items-center gap-3 px-3 py-2.5 text-left">
                  {on ? <SquareCheck className="h-5 w-5 shrink-0 text-[#0B57D0]" /> : <Square className="h-5 w-5 shrink-0 text-[#98A2B3]" />}
                  <div className="min-w-0 flex-1">
                    <p className={cn('m-0 truncate text-sm font-semibold', !on && 'text-[#98A2B3] line-through')}>{l.name}</p>
                    <p className="m-0 text-xs text-[#5B6472]">Attendu {l.expected} · compté {l.counted}{l.reason_label ? ` · ${l.reason_label}` : ''}</p>
                  </div>
                  <div className="text-right">
                    <p className={cn('m-0 font-bold', l.diff > 0 ? 'text-[#15803D]' : 'text-[#B42318]')}>{l.diff > 0 ? `+${l.diff}` : l.diff}</p>
                    <p className="m-0 text-[11px] text-[#5B6472]">{fcfa(l.value)}</p>
                  </div>
                </button>
              );
            })}
          </div>
          <Muted>Les petits écarts ont déjà été corrigés. Décochez une ligne pour la refuser ; le stock change seulement pour les lignes cochées.</Muted>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setRejectStaff(r)} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#FDA29B] bg-white text-sm font-semibold text-[#B42318]"><X className="h-4 w-4" />Tout refuser</button>
            <button onClick={() => approveStaff(r)} disabled={busy === r.id} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#15803D] text-sm font-semibold text-white disabled:opacity-60">
              {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {(r.lines || []).every((l) => !unchecked[l.id]) ? 'Accepter tout' : `Accepter ${(r.lines || []).filter((l) => !unchecked[l.id]).length}`}
            </button>
          </div>
        </Card>
      ) : (
        <Card key={r.id} className="gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDE9FE] text-[#6D28D9]"><ShoppingCart className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="m-0 truncate font-semibold">{r.client_name || 'Client'}</p>
                <span className="shrink-0 rounded-full bg-[#EDE9FE] px-2 py-0.5 text-[11px] font-semibold text-[#6D28D9]">Annulation de vente</span>
              </div>
              <p className="m-0 text-xs text-[#5B6472]">CMD-{r.entity_id.slice(0, 8).toUpperCase()} · demandé par {r.requested_by_name || 'un employé'} · {dateFr(r.created_at, { day: 'numeric', month: 'short' })}</p>
            </div>
          </div>
          <div className="rounded-xl bg-[#F9FAFB] p-3 text-sm">
            <p className="m-0 text-lg font-bold">{fcfa(r.total)}</p>
            <p className="m-0">{Number(r.paid) > 0 ? `Payé ${fcfa(r.paid)}${r.methods ? ` (${r.methods.split(', ').map(payLabel).join(', ')})` : ''}` : 'Rien payé'} · {DELIVERY_FR[r.delivery || 'none']}</p>
            <p className="m-0 text-[#344054]">Motif : « {[r.reason_label, r.reason].filter(Boolean).join(' : ')} »</p>
          </div>
          <Muted>Même effet que l'annulation actuelle : le stock livré revient, l'argent reçu est à rendre, la facture est annulée.</Muted>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setRejectStaff(r)} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#FDA29B] bg-white text-sm font-semibold text-[#B42318]"><X className="h-4 w-4" />Refuser</button>
            <button onClick={() => approveStaff(r)} disabled={busy === r.id} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#DC2626] text-sm font-semibold text-white disabled:opacity-60">
              {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Annuler la vente
            </button>
          </div>
        </Card>
      ))}

      {shownPos.map((o) => (
        <Card key={o.id} className="gap-3">
          <Link to={`/patron/achats/bon/${o.id}`} className="flex items-start gap-3 text-[#101828] no-underline">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDE9FE] text-[#6D28D9]"><Truck className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="m-0 truncate font-semibold">{o.supplier_name}</p>
                <span className="shrink-0 text-[11px] text-[#5B6472]">{dateFr(o.created_at, { day: 'numeric', month: 'short' })}</span>
              </div>
              <p className="m-0 text-xs text-[#5B6472]">Bon de commande {o.number} · {o.line_count} article(s){o.company === 'albouraq' ? ' · Al Bouraq' : ''}</p>
              <p className="m-0 mt-1 text-sm font-medium">{fcfa(o.total_xof)} · préparé par {o.created_by_name || '—'}</p>
            </div>
            <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-[#98A2B3]" />
          </Link>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setRejectPo(o)} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#FDA29B] bg-white text-sm font-semibold text-[#B42318]"><X className="h-4 w-4" />Refuser</button>
            <button onClick={() => validatePo(o)} disabled={busy === o.id} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#15803D] text-sm font-semibold text-white disabled:opacity-60">
              {busy === o.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Valider
            </button>
          </div>
        </Card>
      ))}

      {filter !== 'achats' && filter !== 'ventes' && shown.map((i) => {
        const k = KINDS[i.type];
        const name = i.type === 'depense' ? i.employe || 'Employé' : `${i.first_name} ${i.last_name}`;
        const key = `${i.type}-${i.id}`;
        const expanded = open === key;
        return (
          <Card key={key} className="gap-3">
            <button className="flex items-start gap-3 text-left" onClick={() => setOpen(expanded ? null : key)}>
              <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', k.tone)}><k.icon className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="m-0 truncate font-semibold">{name}</p>
                  <span className="shrink-0 text-[11px] text-[#5B6472]">{dateFr(i.created_at, { day: 'numeric', month: 'short' })}</span>
                </div>
                <p className="m-0 text-xs text-[#5B6472]">{k.label}{i.position ? ` · ${i.position}` : ''}{i.company === 'albouraq' ? ' · Al Bouraq' : ''}</p>
                <p className="m-0 mt-1 text-sm font-medium">{describe(i)}</p>
                {i.reason && <p className="m-0 text-sm text-[#344054]">« {i.reason} »</p>}
              </div>
            </button>

            {expanded && (
              <div className="rounded-xl bg-[#F9FAFB] p-3 text-sm">
                {i.type === 'leave' && i.balance && (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div><p className="m-0 font-bold">{i.balance.acquired} j</p><Muted>Acquis</Muted></div>
                      <div><p className="m-0 font-bold">{i.balance.taken} j</p><Muted>Pris</Muted></div>
                      <div><p className="m-0 font-bold text-[#15803D]">{i.balance.remaining} j</p><Muted>Restant</Muted></div>
                    </div>
                    <p className="m-0 mt-2">Après validation : <b>{Math.max(0, i.balance.remaining - Number(i.days || 0))} jour(s)</b> restant(s)</p>
                    {i.overlaps?.length ? <p className="m-0 mt-1 text-[#B54708]">Absent(s) en même temps : {i.overlaps.join(', ')}</p> : <p className="m-0 mt-1 text-[#5B6472]">Personne d'autre absent sur ces dates.</p>}
                  </>
                )}
                {i.type === 'overtime' && <p className="m-0">Durée déclarée : <b>{hours(i.minutes)}</b>. Vous pouvez ajuster la durée retenue depuis l'admin web.</p>}
                {i.type === 'advance' && i.base_salary && (
                  <p className="m-0">Retenue : <b>{fcfa(i.monthly)}</b> par mois dès {monthLabel(i.first_period || '')}, soit {Math.round((Number(i.monthly) / Number(i.base_salary)) * 100)} % du salaire de base ({fcfa(i.base_salary)}).</p>
                )}
                {i.type === 'justification' && <p className="m-0">Validée, la retenue prévue pour ce jour est annulée.</p>}
                
                {i.doc_url && <a href={i.doc_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 font-semibold text-[#0B57D0]"><Paperclip className="h-4 w-4" />Ouvrir le justificatif</a>}
              </div>
            )}

            {i.type === 'depense' && (
              <Link to={`/patron/depenses/${i.id}`} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#0B57D0] text-sm font-semibold text-white no-underline">
                Vérifier le reçu et décider<ChevronRight className="h-4 w-4" />
              </Link>
            )}
            {i.type !== 'depense' && (
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setReject(i)} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#FDA29B] bg-white text-sm font-semibold text-[#B42318]">
                  <X className="h-4 w-4" />Refuser
                </button>
                <button onClick={() => approve(i)} disabled={busy === i.id} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#15803D] text-sm font-semibold text-white disabled:opacity-60">
                  {busy === i.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Valider
                </button>
              </div>
            )}
          </Card>
        );
      })}

      <ReasonDialog
        open={!!rejectStaff} onOpenChange={(o) => !o && setRejectStaff(null)} tone="destructive" label="Motif du refus"
        title={rejectStaff?.kind === 'product_delete' ? 'Garder le produit' : rejectStaff?.kind === 'inventory' ? 'Refuser les écarts' : "Refuser l'annulation"}
        description={rejectStaff?.kind === 'product_delete' ? "Le produit reste en vente. L'employé voit votre motif dans son application."
          : rejectStaff?.kind === 'inventory' ? "Le stock ne change pas pour ces écarts. L'employé voit votre motif." : "La vente reste valable. L'employé voit votre motif dans son application."}
        confirm="Confirmer le refus"
        onConfirm={async (note) => { await demandes(`/${rejectStaff!.id}/reject`, { note }); toast.success('Demande refusée'); load(); }}
      />
      <ReasonDialog
        open={!!rejectPo} onOpenChange={(o) => !o && setRejectPo(null)} tone="destructive" label="Motif du refus"
        title={`Refuser ${rejectPo?.number || ''}`} description="Le bon revient en brouillon chez la personne qui l'a préparé, avec votre motif." confirm="Confirmer le refus"
        onConfirm={async (reason) => { await achatsSend('POST', `/orders/${rejectPo!.id}/reject`, { reason }); toast.success('Bon refusé'); load(); }}
      />
      <ReasonDialog
        open={!!reject} onOpenChange={(o) => !o && setReject(null)} tone="destructive" label="Motif du refus"
        title={`Refuser la demande de ${reject?.first_name || ''}`} description="Le motif est obligatoire. L'employé le reçoit sur WhatsApp et dans son espace." confirm="Confirmer le refus"
        onConfirm={async (note) => { await rhSend('POST', `/requests/${reject!.kind}/${reject!.id}/reject`, { note }); toast.success('Demande refusée'); load(); }}
      />
    </div>
  );
}
