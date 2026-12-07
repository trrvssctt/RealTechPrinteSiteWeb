import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, FileDown, Loader2, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dateFr, errMsg, fcfa, num } from '@/lib/immo';
import { PAY_METHODS, currentPeriod, monthLabel, openRhPdf, rhGet, rhSend, shiftPeriod, todayDakar, type Company, type PayLine, type PayMethod } from '@/lib/rh';
import { Card, Muted, PageTitle } from './PatronLayout';

interface Row {
  id?: string; employee_id: string; first_name: string; last_name: string; pay_method: PayMethod; ready: boolean; blockers: string[]; warnings: string[];
  lines: PayLine[]; gross: number | string; net: number | string;
}
interface Preview {
  run: { status: 'BROUILLON' | 'VALIDEE' | 'PAYEE'; paid_at: string | null; validated_at?: string | null } | null; settings_validated: boolean; employees: Row[]; pay_day?: string;
  totals: { employees: number; excluded?: number; gross: number; net: number; employer_cost: number; employer_charges?: number; by_method?: Record<string, number> };
}
const STEPS = ['Contrôle', 'Récapitulatif', 'Valider', 'Payer'];

/** Paie sur le téléphone : contrôle → récapitulatif → validation → paiement. */
export default function PatronPaie() {
  const [company, setCompany] = useState<Company>('realtech');
  const [period, setPeriod] = useState(shiftPeriod(currentPeriod(), -1));
  const [p, setP] = useState<Preview | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('');
  const [payDate, setPayDate] = useState(todayDakar());
  const [send, setSend] = useState(true);

  const load = useCallback(() => {
    setP(null);
    rhGet<Preview>(`/payroll/${company}/${period}`).then((r) => {
      setP(r);
      setStep(r.run?.status === 'PAYEE' ? 3 : r.run?.status === 'VALIDEE' ? 3 : 0);
    }).catch((e) => toast.error(errMsg(e)));
  }, [company, period]);
  useEffect(load, [load]);

  const status = p?.run?.status || 'BROUILLON';
  const ready = (p?.employees || []).filter((e) => e.ready);
  const warned = ready.filter((e) => e.warnings?.length);
  const blocked = (p?.employees || []).filter((e) => !e.ready);
  const advances = ready.flatMap((e) => e.lines.filter((l) => l.code === 'AVANCE').map((l) => ({ e, l })));

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-3">
      <PageTitle title={`Paie de ${monthLabel(period)}`} subtitle={p ? `${p.employees.length} employé(s)${p.pay_day ? ` · jour de paie : ${dateFr(p.pay_day, { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}` : undefined} />
      <div className="flex items-center gap-2">
        <button aria-label="Mois précédent" onClick={() => setPeriod((x) => shiftPeriod(x, -1))} className="flex h-9 w-9 items-center justify-center rounded-lg border bg-white"><ChevronLeft className="h-4 w-4" /></button>
        <button aria-label="Mois suivant" onClick={() => setPeriod((x) => shiftPeriod(x, 1))} className="flex h-9 w-9 items-center justify-center rounded-lg border bg-white"><ChevronRight className="h-4 w-4" /></button>
        <div className="ml-auto flex rounded-lg border bg-white p-0.5">
          {(['realtech', 'albouraq'] as Company[]).map((c) => (
            <button key={c} onClick={() => setCompany(c)} className={cn('rounded-md px-3 py-1.5 text-xs font-semibold', company === c ? 'bg-[#0B57D0] text-white' : 'text-[#5B6472]')}>{c === 'realtech' ? 'RealTech' : 'Al Bouraq'}</button>
          ))}
        </div>
      </div>

      <ol className="m-0 grid list-none grid-cols-4 gap-1 p-0">
        {STEPS.map((s, i) => (
          <li key={s} className={cn('rounded-lg py-1.5 text-center text-[11px] font-semibold', i < step ? 'bg-[#DCFCE7] text-[#15803D]' : i === step ? 'bg-[#0B57D0] text-white' : 'bg-white text-[#5B6472]')}>{i + 1}. {s}</li>
        ))}
      </ol>

      {!p ? <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div> : p.employees.length === 0 ? (
        <Card><Muted>Aucun employé concerné par ce mois.</Muted></Card>
      ) : (
        <>
          {!p.settings_validated && (
            <div className="flex gap-2 rounded-xl border border-[#FEC84B] bg-[#FFFAEB] p-3 text-xs text-[#B54708]"><AlertTriangle className="h-4 w-4 shrink-0" />Taux sociaux et barème IR pas encore validés par un comptable.</div>
          )}

          {step === 0 && status === 'BROUILLON' && (
            <>
              <Card className="flex-row items-center gap-3"><Check className="h-6 w-6 text-[#15803D]" /><div><p className="m-0 font-semibold">{ready.length - warned.length} employé(s) prêt(s)</p><Muted>Aucun problème détecté pour eux</Muted></div></Card>
              {advances.length > 0 && (
                <Card>
                  <span className="text-sm font-semibold">Prêts et avances · {advances.length} retenue(s)</span>
                  {advances.map(({ e, l }) => <div key={`${e.employee_id}-${l.ref}`} className="flex justify-between text-sm"><span>{e.first_name} {e.last_name} · {l.label}</span><b>−{num(l.retenue)}</b></div>)}
                </Card>
              )}
              {warned.length > 0 && (
                <Card>
                  <span className="text-sm font-semibold text-[#B54708]">Avertissements · {warned.length} à vérifier</span>
                  {warned.map((e) => (
                    <div key={e.employee_id} className="text-sm"><p className="m-0 font-medium">{e.first_name} {e.last_name}</p>{e.warnings.map((w) => <p key={w} className="m-0 text-xs text-[#B54708]">⚠ {w}</p>)}</div>
                  ))}
                  <Link to="/patron/valider" className="text-xs font-semibold text-[#0B57D0] no-underline">Voir les demandes en attente</Link>
                </Card>
              )}
              {blocked.length > 0 && (
                <Card>
                  <span className="text-sm font-semibold text-[#B42318]">Bloqués · {blocked.length} exclu(s)</span>
                  {blocked.map((e) => (
                    <Link key={e.employee_id} to={`/patron/rh/employe/${e.employee_id}`} className="flex items-start gap-2 text-sm text-[#101828] no-underline">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B42318]" /><span><b>{e.first_name} {e.last_name}</b> · {e.blockers.join(' · ')}</span>
                    </Link>
                  ))}
                </Card>
              )}
              <button disabled={!ready.length} onClick={() => setStep(1)} className="h-12 rounded-xl bg-[#0B57D0] font-semibold text-white disabled:opacity-50">Continuer vers le récapitulatif</button>
            </>
          )}

          {(step === 1 || step === 2) && status === 'BROUILLON' && (
            <>
              <Card className="bg-gradient-to-br from-[#0B57D0] to-[#1E3A8A] text-white">
                <span className="text-xs text-blue-100">Net total à payer</span>
                <span className="text-3xl font-bold">{fcfa(p.totals.net)}</span>
                <span className="text-xs text-blue-100">Coût total employeur : {fcfa(p.totals.employer_cost)}</span>
              </Card>
              <div className="grid grid-cols-2 gap-2">
                <Card className="gap-0.5 p-3"><Muted>Masse brute</Muted><b>{num(p.totals.gross)}</b><Muted>FCFA · {p.totals.employees} employé(s)</Muted></Card>
                <Card className="gap-0.5 p-3"><Muted>Charges patronales</Muted><b>{num(p.totals.employer_charges || 0)}</b><Muted>FCFA · IPRES, CSS, CFCE</Muted></Card>
              </div>
              <Card className="gap-0 p-0">
                {ready.map((e) => {
                  const ret = e.lines.filter((l) => l.code === 'AVANCE').reduce((t, l) => t + l.retenue, 0);
                  return (
                    <div key={e.employee_id} className="flex items-center justify-between gap-2 border-b border-[#F2F4F7] px-4 py-2.5 last:border-0">
                      <div><p className="m-0 text-sm font-semibold">{e.first_name} {e.last_name}</p><Muted>Brut {num(e.gross)}{ret ? ` · −${num(ret)} retenue` : ''}</Muted></div>
                      <div className="text-right"><Muted>Net</Muted><p className="m-0 font-bold">{num(e.net)}</p></div>
                    </div>
                  );
                })}
              </Card>
              {blocked.length > 0 && <Muted>{blocked.map((e) => `${e.first_name} ${e.last_name}`).join(', ')} : exclu(s) de cette paie.</Muted>}
              <button disabled={busy} onClick={() => run(() => rhSend('POST', `/payroll/${company}/${period}/validate`), 'Paie validée : bulletins générés')}
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0B57D0] font-semibold text-white disabled:opacity-60">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}Valider la paie
              </button>
              <button onClick={() => setStep(0)} className="text-sm font-semibold text-[#5B6472]">Retour au contrôle</button>
            </>
          )}

          {status !== 'BROUILLON' && (
            <>
              <Card className={cn('flex-row items-center gap-3', status === 'PAYEE' ? 'border-[#ABEFC6] bg-[#ECFDF3]' : '')}>
                <Check className="h-6 w-6 text-[#15803D]" />
                <div>
                  <p className="m-0 font-semibold">{status === 'PAYEE' ? `Paie versée le ${dateFr(p.run?.paid_at)}` : 'Paie validée'}</p>
                  <Muted>{p.employees.length} bulletin(s) · net total {fcfa(p.totals.net)}</Muted>
                </div>
              </Card>
              {status === 'VALIDEE' && (
                <Card>
                  <span className="text-sm font-semibold">Mode de paiement</span>
                  <Muted>Selon la fiche de chaque employé : {Object.entries(p.totals.by_method || {}).map(([k, n]) => `${PAY_METHODS[k as PayMethod] || k} : ${n}`).join(' · ') || '—'}</Muted>
                  <div className="flex flex-wrap gap-1.5">
                    {[['', 'Selon la fiche'], ...Object.entries(PAY_METHODS)].map(([k, l]) => (
                      <button key={k || 'fiche'} onClick={() => setMethod(k)} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold', method === k ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'bg-white')}>{l}</button>
                    ))}
                  </div>
                  <label className="text-sm font-semibold">Date du paiement</label>
                  <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="h-11 rounded-xl border px-3" />
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} className="h-4 w-4" />Envoyer les bulletins sur WhatsApp</label>
                  <Muted>Les bulletins sont aussi visibles dans « Mes bulletins » du portail employé.</Muted>
                  <button disabled={busy} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#15803D] font-semibold text-white disabled:opacity-60"
                    onClick={() => run(async () => {
                      const r = await rhSend<{ sent: number; failed: string[] }>('POST', `/payroll/${company}/${period}/pay`, { method: method || null, paid_at: payDate, send });
                      if (send && r.failed?.length) toast.warning(`${r.sent} envoyé(s), ${r.failed.length} échec(s) : ${r.failed[0]}`);
                    }, 'Paie marquée payée')}>
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}Marquer payé{send ? ' et envoyer' : ''}
                  </button>
                </Card>
              )}
              <Card className="gap-0 p-0">
                {p.employees.map((e) => (
                  <button key={e.id || e.employee_id} disabled={!e.id} onClick={() => openRhPdf(`/payslips/${e.id}/pdf`).catch((x) => toast.error(errMsg(x)))}
                    className="flex items-center justify-between gap-2 border-b border-[#F2F4F7] px-4 py-2.5 text-left last:border-0">
                    <span className="text-sm font-semibold">{e.first_name} {e.last_name}</span>
                    <span className="flex items-center gap-2 text-sm font-bold">{num(e.net)}<FileDown className="h-4 w-4 text-[#0B57D0]" /></span>
                  </button>
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
