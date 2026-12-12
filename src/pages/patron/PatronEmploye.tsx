import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Ban, FileDown, KeyRound, Loader2, MessageCircle, Pause, Phone, Play, RefreshCw } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import {
  CONTRACT_TYPES, LEAVE_KINDS, PAY_METHODS, REQ_STATUS, daysBetween, hours, monthLabel, openRhPdf, rhGet, rhSend, todayDakar, type EmployeeDetail,
} from '@/lib/rh';
import { Field, ReasonDialog, StatusPill } from '@/components/rh/RhUi';
import ContractDialog from '@/components/rh/ContractDialog';
import { useActivatePortal } from '@/components/rh/LinkAccount';
import { Card, CardTitle, Muted } from './PatronLayout';
import { StatusChip, ini } from './PatronRh';

const TABS = ['Général', 'Contrat', 'Congés', 'Paie'] as const;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="flex justify-between gap-3 border-b border-[#F2F4F7] py-2 text-sm last:border-0"><span className="text-[#5B6472]">{label}</span><span className="text-right font-medium">{value}</span></div>;
}

export default function PatronEmploye() {
  const { id = '' } = useParams();
  const [d, setD] = useState<EmployeeDetail | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Général');
  const [renew, setRenew] = useState(false);
  const [action, setAction] = useState<'suspend' | 'terminate' | null>(null);
  const [effective, setEffective] = useState(todayDakar());
  const [confirmWord, setConfirmWord] = useState('');
  const [code, setCode] = useState<{ code: string; sent: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { rhGet<EmployeeDetail>(`/employees/${id}`).then(setD).catch((e) => toast.error(errMsg(e))); }, [id]);
  useEffect(load, [load]);
  const portal = async () => {
    setBusy(true);
    try { setCode(await rhSend('POST', `/employees/${id}/portal-code`, {})); load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  // Activation : proposer d'abord un compte existant (garde l'historique des ventes)
  const activation = useActivatePortal(id, portal, load);

  if (!d) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
  const c = d.contract;
  const left = c?.end_date ? daysBetween(todayDakar(), c.end_date) : null;
  const wa = d.phone.replace(/\D/g, '');
  const todayStatus = d.attendance.find((a) => a.day === todayDakar());


  return (
    <div className="flex flex-col gap-3">
      <Card className="items-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#EAF1FE] text-xl font-bold text-[#0B57D0]">{ini(d)}</div>
        <div>
          <h1 className="m-0 text-xl font-bold">{d.first_name} {d.last_name}</h1>
          <Muted>{[d.position, d.department, d.company === 'albouraq' ? 'Al Bouraq' : 'RealTech'].filter(Boolean).join(' · ')}</Muted>
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {todayStatus?.clock_in ? <StatusChip s={todayStatus.late_minutes > 0 ? 'RETARD' : 'PRESENT'} /> : <StatusChip s="NON_POINTE" />}
          {c && <span className="rounded-full bg-[#EAF1FE] px-2 py-0.5 text-[11px] font-semibold text-[#0B57D0]">{CONTRACT_TYPES[c.contract_type]}</span>}
        </div>
        <div className="grid w-full grid-cols-2 gap-2">
          <a href={`tel:+${wa}`} className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E4E7EC] text-sm font-semibold text-[#101828] no-underline"><Phone className="h-4 w-4" />Appeler</a>
          <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#15803D] text-sm font-semibold text-white no-underline"><MessageCircle className="h-4 w-4" />WhatsApp</a>
        </div>
      </Card>

      {c && left != null && left <= 30 && c.status === 'ACTIF' && (
        <div className="flex items-center gap-3 rounded-xl border border-[#FEC84B] bg-[#FFFAEB] p-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-[#B54708]" />
          <div className="flex-1 text-sm"><p className="m-0 font-semibold">Contrat {c.contract_type} : expire {left < 0 ? 'déjà' : `dans ${left} jour(s)`}</p><Muted>Le {dateFr(c.end_date, { day: 'numeric', month: 'long', year: 'numeric' })}</Muted></div>
          <button onClick={() => setRenew(true)} className="rounded-lg bg-[#0B57D0] px-3 py-1.5 text-xs font-semibold text-white">Renouveler</button>
        </div>
      )}

      <div className="flex rounded-xl border border-[#E4E7EC] bg-white p-1">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cn('flex-1 rounded-lg py-2 text-xs font-semibold', tab === t ? 'bg-[#EAF1FE] text-[#0B57D0]' : 'text-[#5B6472]')}>{t}</button>
        ))}
      </div>

      {tab === 'Général' && (
        <>
          <Card>
            <CardTitle icon={RefreshCw} title={`${monthLabel(todayDakar().slice(0, 7))} en un coup d'œil`} />
            <div className="grid grid-cols-4 gap-2 text-center">
              <div><p className="m-0 font-bold text-[#15803D]">{d.month.present} j</p><Muted>Présent</Muted></div>
              <div><p className="m-0 font-bold text-[#C2410C]">{d.month.late_days}</p><Muted>Retard</Muted></div>
              <div><p className="m-0 font-bold text-[#B42318]">{d.month.absences}</p><Muted>Absence</Muted></div>
              <div><p className="m-0 font-bold text-[#0B57D0]">{hours(d.month.overtime_minutes)}</p><Muted>H. sup</Muted></div>
            </div>
            <Muted>Solde congés : {d.balance.remaining} jours · Avance en cours : {d.advances.find((a) => a.status === 'EN_COURS') ? fcfa(Number(d.advances.find((a) => a.status === 'EN_COURS')!.amount) - Number(d.advances.find((a) => a.status === 'EN_COURS')!.repaid)) : 'aucune'}</Muted>
          </Card>
          <Card className="gap-0">
            <Row label="Matricule" value={d.matricule} />
            <Row label="Téléphone" value={d.phone} />
            <Row label="Embauche" value={dateFr(d.hire_date)} />
            <Row label="Salaire de base" value={c ? fcfa(c.base_salary) : '—'} />
            <Row label="Mode de paie" value={`${PAY_METHODS[d.pay_method]}${d.pay_account ? ` · ${d.pay_account}` : ''}`} />
            <Row label="Contact d'urgence" value={d.emergency_name ? `${d.emergency_name} · ${d.emergency_phone || ''}` : '—'} />
            <Row label="Espace employé" value={d.portal.active ? 'Activé' : 'Non activé'} />
          </Card>
          {d.status !== 'SORTI' && (
            <button onClick={d.portal.active ? portal : activation.start} disabled={busy || activation.busy} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-[#E4E7EC] bg-white text-sm font-semibold">
              {busy || activation.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}{d.portal.active ? 'Envoyer un nouveau code' : "Activer son espace employé"}
            </button>
          )}
        </>
      )}

      {tab === 'Contrat' && (c ? (
        <>
          <Card className="gap-0">
            <div className="mb-2 flex items-center justify-between"><span className="font-semibold">{CONTRACT_TYPES[c.contract_type]} · {c.reference}</span><StatusPill map={{ ACTIF: ['Actif', 'green'], SUSPENDU: ['Suspendu', 'amber'] }} value={c.status} /></div>
            <Row label="Poste" value={c.position || '—'} />
            <Row label="Début" value={dateFr(c.start_date)} />
            <Row label="Fin" value={c.end_date ? dateFr(c.end_date) : 'Indéterminée'} />
            <Row label="Période d'essai" value={c.trial_end ? (c.trial_end < todayDakar() ? 'Terminée' : `Jusqu'au ${dateFr(c.trial_end)}`) : 'Aucune'} />
            <Row label="Temps de travail" value={`${Number(c.weekly_hours)} h / semaine`} />
            <Row label="Salaire de base" value={fcfa(c.base_salary)} />
            {(c.allowances || []).map((a) => <Row key={a.label} label={a.label} value={fcfa(a.amount)} />)}
          </Card>
          <Card>
            <span className="text-sm font-semibold">Historique</span>
            {(c.history || []).slice().reverse().map((h, i) => (
              <div key={i} className="text-sm"><p className="m-0 font-medium">{h.action}{h.reason ? ` : ${h.reason}` : ''}</p><Muted>{h.at ? dateFr(h.at) : ''}{h.by ? ` · par ${h.by}` : ''}</Muted></div>
            ))}
          </Card>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => openRhPdf(`/contracts/${c.id}/pdf`).catch((e) => toast.error(errMsg(e)))} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E4E7EC] bg-white text-sm font-semibold"><FileDown className="h-4 w-4" />PDF</button>
            {c.status === 'ACTIF' && <button onClick={() => setRenew(true)} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E4E7EC] bg-white text-sm font-semibold"><RefreshCw className="h-4 w-4" />Renouveler</button>}
            {c.status === 'ACTIF' && <button onClick={() => setAction('suspend')} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E4E7EC] bg-white text-sm font-semibold"><Pause className="h-4 w-4" />Suspendre</button>}
            {c.status === 'SUSPENDU' && (
              <button onClick={async () => { try { await rhSend('POST', `/contracts/${c.id}/reactivate`, {}); toast.success('Contrat réactivé'); load(); } catch (e) { toast.error(errMsg(e)); } }}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E4E7EC] bg-white text-sm font-semibold"><Play className="h-4 w-4" />Réactiver</button>
            )}
            <button onClick={() => { setEffective(todayDakar()); setConfirmWord(''); setAction('terminate'); }} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#FDA29B] bg-white text-sm font-semibold text-[#B42318]"><Ban className="h-4 w-4" />Résilier</button>
          </div>
        </>
      ) : <Card><Muted>Aucun contrat en cours. Créez-le depuis l'admin web (RH › Employés).</Muted></Card>)}

      {tab === 'Congés' && (
        <Card className="gap-0">
          <div className="mb-2 grid grid-cols-3 gap-2 text-center">
            <div><p className="m-0 font-bold">{d.balance.acquired} j</p><Muted>Acquis</Muted></div>
            <div><p className="m-0 font-bold">{d.balance.taken} j</p><Muted>Pris</Muted></div>
            <div><p className="m-0 font-bold text-[#15803D]">{d.balance.remaining} j</p><Muted>Restant</Muted></div>
          </div>
          {d.leaves.map((l) => (
            <div key={l.id} className="flex items-center justify-between gap-2 border-t border-[#F2F4F7] py-2 text-sm">
              <div><p className="m-0 font-medium">{LEAVE_KINDS[l.kind] || l.kind}</p><Muted>{l.start_date === l.end_date ? dateFr(l.start_date) : `${dateFr(l.start_date)} → ${dateFr(l.end_date)}`}</Muted></div>
              <StatusPill map={REQ_STATUS} value={l.status} />
            </div>
          ))}
          {d.leaves.length === 0 && <Muted>Aucune demande.</Muted>}
        </Card>
      )}

      {tab === 'Paie' && (
        <Card className="gap-0">
          {d.payslips.map((p) => (
            <button key={p.id} onClick={() => openRhPdf(`/payslips/${p.id}/pdf`).catch((e) => toast.error(errMsg(e)))} className="flex items-center justify-between gap-2 border-b border-[#F2F4F7] py-3 text-left last:border-0">
              <div><p className="m-0 text-sm font-semibold first-letter:uppercase">{monthLabel(p.period)}</p><Muted>{p.paid_at ? `Payé le ${dateFr(p.paid_at)}` : 'Non payé'}</Muted></div>
              <span className="flex items-center gap-2 text-sm font-bold">{fcfa(p.net)}<FileDown className="h-4 w-4 text-[#0B57D0]" /></span>
            </button>
          ))}
          {d.payslips.length === 0 && <Muted>Aucun bulletin.</Muted>}
        </Card>
      )}

      {renew && c && <ContractDialog open onOpenChange={(o) => !o && setRenew(false)} mode="renew" employeeId={d.id} contract={c} onSaved={load} />}
      <ReasonDialog open={action === 'suspend'} onOpenChange={(o) => !o && setAction(null)} minLength={10} title="Suspendre le contrat" confirm="Suspendre"
        onConfirm={async (reason) => { await rhSend('POST', `/contracts/${c!.id}/suspend`, { reason }); toast.success('Contrat suspendu'); load(); }} />
      <ReasonDialog open={action === 'terminate'} onOpenChange={(o) => !o && setAction(null)} minLength={15} tone="destructive" title="Résilier le contrat ?"
        description={`Action irréversible. ${d.first_name} perdra l'accès à son espace à la date d'effet.`} label="Motif de la résiliation (obligatoire)" confirm="Résilier"
        onConfirm={async (reason) => {
          if (confirmWord.trim().toUpperCase() !== 'RÉSILIER' && confirmWord.trim().toUpperCase() !== 'RESILIER') throw new Error('Tapez RÉSILIER pour confirmer');
          await rhSend('POST', `/contracts/${c!.id}/terminate`, { reason, effective_date: effective }); toast.success('Contrat résilié'); load();
        }}>
        <Field label="Date d'effet"><Input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} /></Field>
        <Field label="Tapez RÉSILIER pour confirmer"><Input value={confirmWord} onChange={(e) => setConfirmWord(e.target.value)} /></Field>
      </ReasonDialog>
      {activation.dialog}
      {code && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4" onClick={() => setCode(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 text-center" onClick={(e) => e.stopPropagation()}>
            <p className="m-0 font-semibold">Code de l'espace employé</p>
            <p className="my-3 font-mono text-4xl font-bold tracking-[0.3em] text-[#0B57D0]">{code.code}</p>
            <Muted>{code.sent ? `Envoyé sur WhatsApp au ${d.phone}.` : "WhatsApp indisponible : communiquez-le vous-même."} Il ne sera plus affiché.</Muted>
            <button onClick={() => setCode(null)} className="mt-4 h-11 w-full rounded-xl bg-[#0B57D0] font-semibold text-white">J'ai noté le code</button>
          </div>
        </div>
      )}
    </div>
  );
}
