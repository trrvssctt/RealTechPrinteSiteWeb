import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowLeft, Ban, CalendarPlus, Clock, Coins, FileDown, FileSignature, Gift, KeyRound, LogOut, Pencil, Play, Pause, RefreshCw, Send,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import {
  CONTRACT_STATUS, CONTRACT_TYPES, EMP_STATUS, LEAVE_KINDS, OT_KINDS, PAY_METHODS, REQ_STATUS, daysBetween, hhmm, hours, monthLabel,
  openRhPdf, rhGet, rhSend, todayDakar, type Contract, type EmployeeDetail,
} from '@/lib/rh';
import { Avatar, CompanyTag, Field, Kpi, ReasonDialog, StatusPill } from '@/components/rh/RhUi';
import EmployeeDialog from '@/components/rh/EmployeeDialog';
import ContractDialog, { type ContractMode } from '@/components/rh/ContractDialog';
import EntryDialog, { type EntryKind } from '@/components/rh/EntryDialogs';
import { useActivatePortal } from '@/components/rh/LinkAccount';

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <p className="font-medium text-gray-900">{children === null || children === undefined || children === '' ? '—' : children}</p>
    </div>
  );
}

export default function RhEmployeDetail() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<EmployeeDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [contractDlg, setContractDlg] = useState<{ mode: ContractMode; contract?: Contract | null } | null>(null);
  const [entry, setEntry] = useState<EntryKind | null>(null);
  const [statusDlg, setStatusDlg] = useState<{ action: 'suspend' | 'terminate'; contract: Contract } | null>(null);
  const [effective, setEffective] = useState(todayDakar());
  const [exitOpen, setExitOpen] = useState(false);
  const [code, setCode] = useState<{ code: string; sent: boolean; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    rhGet<EmployeeDetail>(`/employees/${id}`).then(setD).catch((e) => toast.error(errMsg(e)));
  }, [id]);
  useEffect(load, [load]);

  // Après la création d'un employé : proposer tout de suite le contrat
  useEffect(() => {
    if (d && params.get('contrat') === '1') {
      if (!d.contract) setContractDlg({ mode: 'create' });
      params.delete('contrat');
      setParams(params, { replace: true });
    }
  }, [d, params, setParams]);

  const portalCode = async () => {
    setBusy(true);
    try {
      setCode(await rhSend('POST', `/employees/${id}/portal-code`, {}));
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  // Activation : proposer d'abord un compte existant (garde l'historique des ventes)
  const activation = useActivatePortal(id, portalCode, load);

  const reactivate = async (c: Contract) => {
    try {
      await rhSend('POST', `/contracts/${c.id}/reactivate`, {});
      toast.success('Contrat réactivé');
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (!d) return <div className="space-y-4"><Skeleton className="h-24 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>;

  const name = `${d.first_name} ${d.last_name}`;
  const c = d.contract;
  const left = c?.end_date ? daysBetween(todayDakar(), c.end_date) : null;
  const pending = [...d.leaves, ...d.overtime, ...d.advances].filter((x) => x.status === 'EN_ATTENTE').length;

  return (
    <div>
      {activation.dialog}
      <Link to="/admin/rh/employes" className="mb-3 inline-flex items-center gap-1 text-sm text-gray-600 no-underline hover:text-gray-900"><ArrowLeft className="h-4 w-4" />Employés</Link>

      <div className="mb-6 flex flex-col gap-4 rounded-xl border bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <Avatar name={name} className="h-14 w-14 from-blue-500 to-indigo-600 text-lg" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-gray-900">{name}</h1>
              <StatusPill map={EMP_STATUS} value={d.status} />
              <CompanyTag company={d.company} />
            </div>
            <p className="text-sm text-gray-500">{[d.position, d.department, d.matricule, d.phone].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing(true)}><Pencil className="mr-2 h-4 w-4" />Modifier</Button>
          {d.status !== 'SORTI' && (
            <Button variant="outline" onClick={d.portal.active ? portalCode : activation.start} disabled={busy || activation.busy}>
              <KeyRound className="mr-2 h-4 w-4" />{d.portal.active ? 'Nouveau code' : 'Activer son espace'}
            </Button>
          )}
          {d.status !== 'SORTI' && !c && <Button onClick={() => setContractDlg({ mode: 'create' })}><FileSignature className="mr-2 h-4 w-4" />Nouveau contrat</Button>}
          {d.status !== 'SORTI' && !c && <Button variant="outline" className="text-red-700" onClick={() => setExitOpen(true)}><LogOut className="mr-2 h-4 w-4" />Sortie</Button>}
        </div>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Ce mois-ci" value={`${d.month.present} j présent`} tone="green" sub={`${d.month.late_days} retard(s) · ${d.month.absences} absence(s) non justifiée(s)`} />
        <Kpi label="Heures sup validées" value={hours(d.month.overtime_minutes)} tone="blue" sub={`Retards cumulés : ${hours(d.month.late_minutes)}`} />
        <Kpi label="Congés disponibles" value={`${d.balance.remaining} j`} tone="violet" sub={`${d.balance.acquired} acquis · ${d.balance.taken} pris${d.balance.pending ? ` · ${d.balance.pending} demandé(s)` : ''}`} />
        <Kpi label="Salaire de base" value={c ? fcfa(c.base_salary) : '—'} tone={c ? 'ink' : 'red'} sub={c ? `${CONTRACT_TYPES[c.contract_type]}${c.end_date ? ` · fin ${dateFr(c.end_date)}` : ''}` : 'Aucun contrat en cours'} />
      </div>

      {c && left != null && left <= 30 && c.status === 'ACTIF' && (
        <div className="mb-4 flex flex-col gap-2 rounded-xl border border-orange-200 bg-orange-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-orange-800">Le contrat {c.reference} se termine {left < 0 ? 'déjà' : `dans ${left} jour(s)`} ({dateFr(c.end_date)}).</span>
          <Button size="sm" onClick={() => setContractDlg({ mode: 'renew', contract: c })}><RefreshCw className="mr-2 h-4 w-4" />Renouveler</Button>
        </div>
      )}

      <Tabs defaultValue="contrat">
        <TabsList className="mb-4 flex h-auto flex-wrap justify-start">
          <TabsTrigger value="contrat">Contrat</TabsTrigger>
          <TabsTrigger value="pointage">Pointage</TabsTrigger>
          <TabsTrigger value="demandes">Congés et demandes{pending ? ` (${pending})` : ''}</TabsTrigger>
          <TabsTrigger value="avances">Avances et primes</TabsTrigger>
          <TabsTrigger value="bulletins">Bulletins</TabsTrigger>
          <TabsTrigger value="profil">Profil</TabsTrigger>
        </TabsList>

        {/* ── Contrat ── */}
        <TabsContent value="contrat" className="space-y-4">
          {c ? (
            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold">{CONTRACT_TYPES[c.contract_type]} · {c.reference}</h2>
                  <StatusPill map={CONTRACT_STATUS} value={c.status} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => openRhPdf(`/contracts/${c.id}/pdf`).catch((e) => toast.error(errMsg(e)))}><FileDown className="mr-2 h-4 w-4" />PDF</Button>
                  <Button size="sm" variant="outline" onClick={() => setContractDlg({ mode: 'edit', contract: c })}><Pencil className="mr-2 h-4 w-4" />Avenant</Button>
                  {c.status === 'ACTIF' && <Button size="sm" variant="outline" onClick={() => setContractDlg({ mode: 'renew', contract: c })}><RefreshCw className="mr-2 h-4 w-4" />Renouveler</Button>}
                  {c.status === 'ACTIF' && <Button size="sm" variant="outline" onClick={() => setStatusDlg({ action: 'suspend', contract: c })}><Pause className="mr-2 h-4 w-4" />Suspendre</Button>}
                  {c.status === 'SUSPENDU' && <Button size="sm" variant="outline" onClick={() => reactivate(c)}><Play className="mr-2 h-4 w-4" />Réactiver</Button>}
                  <Button size="sm" variant="outline" className="text-red-700" onClick={() => { setEffective(todayDakar()); setStatusDlg({ action: 'terminate', contract: c }); }}><Ban className="mr-2 h-4 w-4" />Résilier</Button>
                </div>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
                <Info label="Poste">{c.position}</Info>
                <Info label="Début">{dateFr(c.start_date)}</Info>
                <Info label="Fin">{c.end_date ? dateFr(c.end_date) : 'Indéterminée'}</Info>
                <Info label="Fin d'essai">{c.trial_end ? dateFr(c.trial_end) : '—'}</Info>
                <Info label="Salaire de base">{fcfa(c.base_salary)}</Info>
                <Info label="Durée hebdomadaire">{Number(c.weekly_hours)} h</Info>
                <Info label="Lieu">{c.work_location}</Info>
                <Info label="Renouvellements">{c.renewal_count}</Info>
              </div>
              {c.allowances?.length > 0 && (
                <div className="mt-4">
                  <p className="text-xs text-gray-500">Indemnités</p>
                  <ul className="mt-1 text-sm">{c.allowances.map((a) => <li key={a.label}>{a.label} : <b>{fcfa(a.amount)}</b>{a.taxable ? '' : ' (non imposable)'}</li>)}</ul>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed bg-white p-8 text-center">
              <p className="font-semibold">Aucun contrat en cours</p>
              <p className="mt-1 text-sm text-gray-500">Sans contrat, l'employé n'apparaît pas dans la paie.</p>
              {d.status !== 'SORTI' && <Button className="mt-4" onClick={() => setContractDlg({ mode: 'create' })}>Créer un contrat</Button>}
            </div>
          )}

          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <h3 className="font-semibold">Historique des contrats</h3>
            <div className="mt-3 divide-y">
              {d.contracts.map((x) => (
                <div key={x.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{x.reference} · {CONTRACT_TYPES[x.contract_type]} · {dateFr(x.start_date)} → {x.end_date ? dateFr(x.end_date) : '…'}</p>
                    <div className="flex items-center gap-2">
                      <StatusPill map={CONTRACT_STATUS} value={x.status} />
                      <Button size="sm" variant="ghost" onClick={() => openRhPdf(`/contracts/${x.id}/pdf`).catch((e) => toast.error(errMsg(e)))}><FileDown className="h-4 w-4" /></Button>
                    </div>
                  </div>
                  <ul className="mt-1 space-y-0.5 text-xs text-gray-500">
                    {(x.history || []).map((h, i) => (
                      <li key={i}>
                        {h.at ? `${dateFr(h.at)} · ` : ''}<b className="text-gray-700">{h.action}</b>{h.by ? ` par ${h.by}` : ''}{h.reason ? ` — ${h.reason}` : ''}
                        {Array.isArray(h.changes) && h.changes.length > 0 && (
                          <span> ({(h.changes as { field: string; from?: unknown; to?: unknown }[]).map((ch) => `${ch.field} : ${typeof ch.from === 'object' ? '…' : ch.from ?? '—'} → ${typeof ch.to === 'object' ? '…' : ch.to ?? '—'}`).join(' ; ')})</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {d.contracts.length === 0 && <p className="py-4 text-sm text-gray-500">Aucun contrat.</p>}
            </div>
          </div>
        </TabsContent>

        {/* ── Pointage ── */}
        <TabsContent value="pointage">
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">45 derniers jours</h3>
              <Button size="sm" variant="outline" onClick={() => setEntry('attendance')}><Clock className="mr-2 h-4 w-4" />Saisir / corriger</Button>
            </div>
            <table className="mt-3 w-full text-sm">
              <thead className="text-left text-xs uppercase text-gray-500"><tr><th className="py-2">Jour</th><th>Arrivée</th><th>Départ</th><th>Retard</th><th>Source</th></tr></thead>
              <tbody className="divide-y">
                {d.attendance.map((a) => (
                  <tr key={a.day}>
                    <td className="py-2 first-letter:uppercase">{dateFr(a.day, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                    <td>{hhmm(a.clock_in)}</td>
                    <td>{hhmm(a.clock_out)}</td>
                    <td className={a.late_minutes > 0 ? 'font-medium text-orange-700' : 'text-gray-400'}>{a.late_minutes > 0 ? `+${a.late_minutes} min` : '—'}</td>
                    <td className="text-xs text-gray-500">{a.source}{a.note ? ` · ${a.note}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {d.attendance.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucun pointage récent.</p>}
          </div>
        </TabsContent>

        {/* ── Demandes ── */}
        <TabsContent value="demandes" className="space-y-4">
          <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => setEntry('leave')}><CalendarPlus className="mr-2 h-4 w-4" />Saisir un congé ou une absence</Button></div>
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <h3 className="font-semibold">Congés, permissions et justifications</h3>
            <div className="mt-3 divide-y">
              {d.leaves.map((l) => (
                <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <p className="font-medium">{l.kind === 'JUSTIFICATION' ? `Justification ${l.justify_type === 'RETARD' ? 'de retard' : "d'absence"}` : LEAVE_KINDS[l.kind]} · {l.start_date === l.end_date ? dateFr(l.start_date) : `${dateFr(l.start_date)} → ${dateFr(l.end_date)}`}{Number(l.days) ? ` · ${Number(l.days)} j` : ''}</p>
                    <p className="text-xs text-gray-500">{l.reason}{l.decision_note ? ` — décision : ${l.decision_note}` : ''}{l.doc_url && <> · <a href={l.doc_url} target="_blank" rel="noreferrer" className="text-blue-700">pièce jointe</a></>}</p>
                  </div>
                  <StatusPill map={REQ_STATUS} value={l.status} />
                </div>
              ))}
              {d.leaves.length === 0 && <p className="py-4 text-sm text-gray-500">Aucune demande.</p>}
            </div>
          </div>
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <h3 className="font-semibold">Heures supplémentaires</h3>
            <div className="mt-3 divide-y">
              {d.overtime.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <p className="font-medium">{dateFr(o.day)} · {o.start_time.slice(0, 5)} → {o.end_time.slice(0, 5)} · {hours(o.approved_minutes ?? o.minutes)} ({OT_KINDS[o.kind]})</p>
                    <p className="text-xs text-gray-500">{o.reason}{o.decision_note ? ` — ${o.decision_note}` : ''}</p>
                  </div>
                  <StatusPill map={REQ_STATUS} value={o.status} />
                </div>
              ))}
              {d.overtime.length === 0 && <p className="py-4 text-sm text-gray-500">Aucune heure supplémentaire.</p>}
            </div>
          </div>
        </TabsContent>

        {/* ── Avances et primes ── */}
        <TabsContent value="avances" className="space-y-4">
          <div className="flex justify-end gap-2">
            {c && <Button size="sm" variant="outline" onClick={() => setEntry('advance')}><Coins className="mr-2 h-4 w-4" />Accorder une avance</Button>}
            <Button size="sm" variant="outline" onClick={() => setEntry('bonus')}><Gift className="mr-2 h-4 w-4" />Ajouter une prime</Button>
          </div>
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <h3 className="font-semibold">Avances et prêts</h3>
            <div className="mt-3 divide-y">
              {d.advances.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <p className="font-medium">{a.kind === 'PRET' ? 'Prêt' : 'Avance'} de {fcfa(a.amount)} · {a.months} mois · {fcfa(a.monthly)} / mois dès {monthLabel(a.first_period)}</p>
                    <p className="text-xs text-gray-500">{a.reason} · remboursé {fcfa(a.repaid)}</p>
                    {['EN_COURS', 'REMBOURSEE'].includes(a.status) && (
                      <div className="mt-1 h-1.5 w-56 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${Math.min(100, (Number(a.repaid) / Number(a.amount)) * 100)}%` }} /></div>
                    )}
                  </div>
                  <StatusPill map={REQ_STATUS} value={a.status} />
                </div>
              ))}
              {d.advances.length === 0 && <p className="py-4 text-sm text-gray-500">Aucune avance.</p>}
            </div>
          </div>
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <h3 className="font-semibold">Primes</h3>
            <div className="mt-3 divide-y">
              {d.bonuses.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <p className="font-medium">{b.label} · paie de {monthLabel(b.period)}</p>
                    <p className="text-xs text-gray-500">{b.taxable ? 'Imposable' : 'Non imposable'}{b.payslip_id ? ' · versée' : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{fcfa(b.amount)}</span>
                    {!b.payslip_id && (
                      <Button size="sm" variant="ghost" className="text-red-600" onClick={async () => {
                        try { await rhSend('DELETE', `/bonuses/${b.id}`); toast.success('Prime supprimée'); load(); } catch (e) { toast.error(errMsg(e)); }
                      }}>Supprimer</Button>
                    )}
                  </div>
                </div>
              ))}
              {d.bonuses.length === 0 && <p className="py-4 text-sm text-gray-500">Aucune prime.</p>}
            </div>
          </div>
        </TabsContent>

        {/* ── Bulletins ── */}
        <TabsContent value="bulletins">
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="divide-y">
              {d.payslips.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div>
                    <p className="font-medium first-letter:uppercase">{monthLabel(p.period)} · {p.number}</p>
                    <p className="text-xs text-gray-500">Brut {fcfa(p.gross)} · {p.paid_at ? `payé le ${dateFr(p.paid_at)}` : 'non payé'}{p.sent_at ? ' · envoyé sur WhatsApp' : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{fcfa(p.net)}</span>
                    <Button size="sm" variant="outline" onClick={() => openRhPdf(`/payslips/${p.id}/pdf`).catch((e) => toast.error(errMsg(e)))}><FileDown className="h-4 w-4" /></Button>
                    {p.paid_at && (
                      <Button size="sm" variant="outline" onClick={async () => {
                        try { await rhSend('POST', `/payslips/${p.id}/send`); toast.success('Bulletin envoyé'); load(); } catch (e) { toast.error(errMsg(e)); }
                      }}><Send className="h-4 w-4" /></Button>
                    )}
                  </div>
                </div>
              ))}
              {d.payslips.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucun bulletin pour le moment.</p>}
            </div>
          </div>
        </TabsContent>

        {/* ── Profil ── */}
        <TabsContent value="profil">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="grid grid-cols-2 gap-4 rounded-xl border bg-white p-5 shadow-sm">
              <Info label="Téléphone">{d.phone}</Info>
              <Info label="E-mail">{d.email}</Info>
              <Info label="Date d'entrée">{dateFr(d.hire_date)}</Info>
              <Info label="Date de naissance">{d.birth_date ? dateFr(d.birth_date) : '—'}</Info>
              <Info label="Pièce d'identité">{d.id_number}</Info>
              <Info label="Adresse">{d.address}</Info>
              <Info label="Personne à prévenir">{d.emergency_name ? `${d.emergency_name} · ${d.emergency_phone || ''}` : '—'}</Info>
              <Info label="Sortie">{d.exit_date ? dateFr(d.exit_date) : '—'}</Info>
            </div>
            <div className="grid grid-cols-2 gap-4 rounded-xl border bg-white p-5 shadow-sm">
              <Info label="Paiement">{PAY_METHODS[d.pay_method]}{d.pay_account ? ` · ${d.pay_account}` : ''}</Info>
              <Info label="Parts fiscales">{Number(d.family_parts)}</Info>
              <Info label="Cadre">{d.is_cadre ? 'Oui' : 'Non'}</Info>
              <Info label="Espace employé">{d.portal.active ? `Activé${d.portal.last_login_at ? ` · dernière connexion ${dateFr(d.portal.last_login_at)}` : ' · jamais connecté'}` : 'Non activé'}</Info>
              {d.notes && <div className="col-span-2"><Info label="Notes"><span className="whitespace-pre-line font-normal">{d.notes}</span></Info></div>}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      <EmployeeDialog open={editing} onOpenChange={setEditing} employee={d} onSaved={load} />
      {contractDlg && (
        <ContractDialog open onOpenChange={(o) => !o && setContractDlg(null)} mode={contractDlg.mode} employeeId={d.id}
          contract={contractDlg.contract} defaultPosition={d.position} onSaved={load} />
      )}
      {entry && (
        <EntryDialog kind={entry} open onOpenChange={(o) => !o && setEntry(null)} employeeId={d.id} employeeName={name}
          baseSalary={c ? Number(c.base_salary) : undefined} onSaved={load} />
      )}

      <ReasonDialog
        open={statusDlg?.action === 'suspend'} onOpenChange={(o) => !o && setStatusDlg(null)} minLength={10}
        title="Suspendre le contrat" description="Mise à pied, congé sans solde long… Le contrat pourra être réactivé." confirm="Suspendre"
        onConfirm={async (reason) => { await rhSend('POST', `/contracts/${statusDlg!.contract.id}/suspend`, { reason }); toast.success('Contrat suspendu'); load(); }}
      />
      <ReasonDialog
        open={statusDlg?.action === 'terminate'} onOpenChange={(o) => !o && setStatusDlg(null)} minLength={15} tone="destructive"
        title="Résilier le contrat" description="Démission, licenciement, fin d'un commun accord… Le motif est gardé dans l'historique." confirm="Résilier"
        onConfirm={async (reason) => { await rhSend('POST', `/contracts/${statusDlg!.contract.id}/terminate`, { reason, effective_date: effective }); toast.success('Contrat résilié'); load(); }}
      >
        <Field label="Date d'effet"><Input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} /></Field>
      </ReasonDialog>
      <ReasonDialog
        open={exitOpen} onOpenChange={setExitOpen} minLength={0} tone="destructive" label="Commentaire"
        title={`Sortie de ${name}`} description="La fiche passe en « Sorti » et l'accès à l'espace employé est coupé. Les bulletins restent consultables ici." confirm="Confirmer la sortie"
        onConfirm={async (reason) => { await rhSend('POST', `/employees/${d.id}/exit`, { reason, exit_date: effective }); toast.success('Sortie enregistrée'); load(); }}
      >
        <Field label="Date de sortie"><Input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} /></Field>
      </ReasonDialog>

      <Dialog open={!!code} onOpenChange={(o) => !o && setCode(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Code de l'espace employé</DialogTitle>
            <DialogDescription>
              {code?.sent ? `Envoyé sur WhatsApp au ${d.phone}.` : `Pas envoyé sur WhatsApp${code?.error ? ` (${code.error})` : ''} : communiquez-le vous-même.`} Il ne sera plus affiché ensuite.
            </DialogDescription>
          </DialogHeader>
          <p className="text-center font-mono text-4xl font-bold tracking-[0.3em] text-blue-700">{code?.code}</p>
          <p className="text-center text-sm text-gray-500">Connexion avec le numéro {d.phone}</p>
          <DialogFooter><Button onClick={() => setCode(null)}>J'ai noté le code</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
