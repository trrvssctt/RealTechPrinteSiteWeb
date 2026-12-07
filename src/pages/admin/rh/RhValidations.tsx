import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { CalendarDays, Check, Clock, Coins, FileWarning, Receipt, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import { LEAVE_KINDS, OT_KINDS, hours, monthLabel, rhGet, rhSend, type Balance, type Company, type LeaveKind } from '@/lib/rh';
import { Avatar, CompanySwitch, CompanyTag, Empty, Field, ReasonDialog, RhHeader, useCompany } from '@/components/rh/RhUi';

export interface InboxItem {
  id: string; type: 'leave' | 'justification' | 'overtime' | 'advance' | 'depense'; kind: 'leave' | 'overtime' | 'advance' | 'depense';
  employee_id?: string; first_name?: string; last_name?: string; position?: string | null; company: Company; created_at: string;
  // congé / justification
  leave_kind?: LeaveKind; start_date?: string; end_date?: string; days?: string; justify_type?: string; reason?: string; doc_url?: string | null;
  balance?: Balance; overlaps?: string[]; department?: string | null;
  // heures sup
  day?: string; start_time?: string; end_time?: string; minutes?: number; ot_kind?: keyof typeof OT_KINDS;
  // avance
  advance_kind?: 'AVANCE' | 'PRET'; amount?: string; months?: number; monthly?: string; first_period?: string; base_salary?: string | null;
  // dépense
  description?: string; categorie?: string; montant?: string; employe?: string;
}

const ICONS = { leave: CalendarDays, justification: FileWarning, overtime: Clock, advance: Coins, depense: Receipt };
const TITLES = { leave: 'Congé', justification: 'Justification', overtime: 'Heures sup', advance: 'Avance', depense: 'Dépense' };

export function describe(i: InboxItem) {
  if (i.type === 'leave') return `${LEAVE_KINDS[i.leave_kind as LeaveKind] || 'Congé'} · ${i.start_date === i.end_date ? dateFr(i.start_date) : `${dateFr(i.start_date)} → ${dateFr(i.end_date)}`} · ${Number(i.days)} j`;
  if (i.type === 'justification') return `${i.justify_type === 'RETARD' ? 'Retard' : 'Absence'} du ${dateFr(i.start_date)}`;
  if (i.type === 'overtime') return `${dateFr(i.day)} · ${i.start_time?.slice(0, 5)} → ${i.end_time?.slice(0, 5)} · ${hours(i.minutes)}${i.ot_kind && i.ot_kind !== 'JOUR' ? ` (${OT_KINDS[i.ot_kind]})` : ''}`;
  if (i.type === 'advance') return `${i.advance_kind === 'PRET' ? 'Prêt' : 'Avance'} de ${fcfa(i.amount)} sur ${i.months} mois · ${fcfa(i.monthly)} / mois`;
  return `${i.description || i.categorie || 'Dépense'} · ${fcfa(i.montant)}`;
}

export default function RhValidations() {
  const [company, setCompany] = useCompany();
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [filter, setFilter] = useState<string>('');
  const [reject, setReject] = useState<InboxItem | null>(null);
  const [otMinutes, setOtMinutes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    rhGet<InboxItem[]>(`/inbox${company ? `?company=${company}` : ''}`).then(setItems).catch((e) => toast.error(errMsg(e)));
  }, [company]);
  useEffect(load, [load]);

  const approve = async (i: InboxItem) => {
    setBusy(i.id);
    try {
      const body: Record<string, unknown> = {};
      if (i.type === 'overtime' && otMinutes[i.id]) body.approved_minutes = Math.round(Number(otMinutes[i.id]) * 60);
      const r = await rhSend<{ notified?: boolean }>('POST', `/requests/${i.kind}/${i.id}/approve`, body);
      toast.success(r.notified ? 'Validé · employé prévenu sur WhatsApp' : 'Validé');
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const counts = (items || []).reduce<Record<string, number>>((m, i) => ({ ...m, [i.type]: (m[i.type] || 0) + 1 }), {});
  const shown = (items || []).filter((i) => !filter || i.type === filter);

  return (
    <div>
      <RhHeader title="Validations" subtitle="Demandes des employés en attente de votre décision" badge={items?.length} actions={<CompanySwitch value={company} onChange={setCompany} />} />

      <div className="mb-4 flex flex-wrap gap-2">
        {[['', `Tout (${items?.length || 0})`], ...Object.entries(TITLES).map(([k, l]) => [k, `${l} (${counts[k] || 0})`])].map(([k, l]) => (
          <Button key={k || 'all'} size="sm" variant={filter === k ? 'default' : 'outline'} onClick={() => setFilter(k)}>{l}</Button>
        ))}
      </div>

      {!items ? <Skeleton className="h-64 rounded-xl" /> : shown.length === 0 ? (
        <Empty title="Rien à valider" text="Les nouvelles demandes arrivent ici et sur l'application du patron." />
      ) : (
        <div className="space-y-3">
          {shown.map((i) => {
            const Icon = ICONS[i.type];
            const name = i.type === 'depense' ? i.employe || 'Employé' : `${i.first_name} ${i.last_name}`;
            return (
              <div key={`${i.type}-${i.id}`} className="rounded-xl border bg-white p-4 shadow-sm">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="flex gap-3">
                    <Avatar name={name} className="from-blue-500 to-indigo-600" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {i.employee_id ? <Link to={`/admin/rh/employes/${i.employee_id}`} className="font-semibold text-gray-900 hover:underline">{name}</Link> : <span className="font-semibold">{name}</span>}
                        <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700"><Icon className="h-3.5 w-3.5" />{TITLES[i.type]}</span>
                        {!company && <CompanyTag company={i.company} />}
                        <span className="text-xs text-gray-400">demandé le {dateFr(i.created_at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-gray-900">{describe(i)}</p>
                      {i.reason && <p className="text-sm text-gray-600">« {i.reason} »</p>}
                      {i.type === 'leave' && i.balance && (
                        <p className="mt-1 text-xs text-gray-500">
                          Solde : {i.balance.remaining} j disponible(s){i.overlaps?.length ? <span className="text-orange-700"> · absent(s) en même temps : {i.overlaps.join(', ')}</span> : ''}
                        </p>
                      )}
                      {i.type === 'advance' && i.base_salary && (
                        <p className="mt-1 text-xs text-gray-500">Retenue = {Math.round((Number(i.monthly) / Number(i.base_salary)) * 100)} % du salaire de base ({fcfa(i.base_salary)}) · dès {monthLabel(i.first_period || '')}</p>
                      )}
                      {i.doc_url && <a href={i.doc_url} target="_blank" rel="noreferrer" className="text-xs text-blue-700">Voir la pièce justificative</a>}
                    </div>
                  </div>
                  {i.type === 'depense' ? (
                    <Link to="/admin/depenses"><Button size="sm" variant="outline">Ouvrir les dépenses</Button></Link>
                  ) : (
                    <div className="flex flex-wrap items-end gap-2">
                      {i.type === 'overtime' && (
                        <Field label="Heures retenues" className="w-32">
                          <Input type="number" step="0.25" min="0" placeholder={String(Math.round(((i.minutes || 0) / 60) * 100) / 100)}
                            value={otMinutes[i.id] || ''} onChange={(e) => setOtMinutes((m) => ({ ...m, [i.id]: e.target.value }))} />
                        </Field>
                      )}
                      <Button size="sm" variant="outline" className="text-red-700" onClick={() => setReject(i)}><X className="mr-1 h-4 w-4" />Refuser</Button>
                      <Button size="sm" disabled={busy === i.id} onClick={() => approve(i)}><Check className="mr-1 h-4 w-4" />Valider</Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ReasonDialog
        open={!!reject} onOpenChange={(o) => !o && setReject(null)} tone="destructive" label="Motif du refus (envoyé à l'employé)"
        title={`Refuser : ${reject ? describe(reject) : ''}`} confirm="Refuser"
        onConfirm={async (note) => { await rhSend('POST', `/requests/${reject!.kind}/${reject!.id}/reject`, { note }); toast.success('Demande refusée'); load(); }}
      />
    </div>
  );
}
