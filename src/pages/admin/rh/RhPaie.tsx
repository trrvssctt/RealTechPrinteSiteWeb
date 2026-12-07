import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, FileDown, Loader2, RotateCcw, Send, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { dateFr, errMsg, fcfa, num } from '@/lib/immo';
import { PAY_METHODS, RUN_STATUS, currentPeriod, monthLabel, openRhPdf, rhGet, rhSend, shiftPeriod, todayDakar, type Company, type PayLine, type PayMethod } from '@/lib/rh';
import { CompanySwitch, Field, Kpi, NativeSelect, ReasonDialog, RhHeader, StatusPill } from '@/components/rh/RhUi';

interface Row {
  id?: string; employee_id: string; first_name: string; last_name: string; position: string | null; matricule: string; pay_method: PayMethod;
  ready: boolean; blockers: string[]; warnings: string[]; lines: PayLine[]; gross: number | string; deductions: number | string; net: number | string;
  employer_cost: number | string; base_salary?: number; number?: string; paid_at?: string | null; sent_at?: string | null; send_error?: string | null;
}
interface Preview {
  company: Company; period: string; run: { id: string; status: 'BROUILLON' | 'VALIDEE' | 'PAYEE'; paid_at: string | null } | null;
  settings_validated: boolean; employees: Row[]; pay_day?: string;
  totals: { employees: number; excluded?: number; gross: number; net: number; employer_cost: number; employer_charges?: number; advances?: number; by_method?: Record<string, number> };
}

const STEPS = ['Aperçu', 'Validation', 'Paiement', 'Bulletins'];

export default function RhPaie() {
  const [params] = useSearchParams();
  const [company, setCompany] = useState<Company>((params.get('societe') as Company) || (localStorage.getItem('rhCompany') as Company) || 'realtech');
  const [period, setPeriod] = useState(params.get('mois') || shiftPeriod(currentPeriod(), -1));
  const [p, setP] = useState<Preview | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [payMethod, setPayMethod] = useState('');
  const [payDate, setPayDate] = useState(todayDakar());
  const [send, setSend] = useState(true);
  const [reopen, setReopen] = useState(false);

  const load = useCallback(() => {
    setP(null);
    rhGet<Preview>(`/payroll/${company}/${period}`).then(setP).catch((e) => toast.error(errMsg(e)));
  }, [company, period]);
  useEffect(load, [load]);

  const status = p?.run?.status || 'BROUILLON';
  const step = status === 'PAYEE' ? 3 : status === 'VALIDEE' ? 2 : 0;
  const future = period >= currentPeriod();

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const pay = () => act(async () => {
    const r = await rhSend<{ sent: number; failed: string[] }>('POST', `/payroll/${company}/${period}/pay`, { method: payMethod || null, paid_at: payDate, send });
    setPayOpen(false);
    if (send && r.failed?.length) toast.warning(`${r.sent} bulletin(s) envoyé(s), ${r.failed.length} échec(s) : ${r.failed[0]}`);
  }, 'Paie marquée payée');

  return (
    <div>
      <RhHeader
        title="Paie"
        subtitle="Bulletins calculés à partir des contrats, du pointage, des congés, des heures sup, des primes et des avances"
        actions={<CompanySwitch value={company} onChange={(c) => c && setCompany(c)} allowAll={false} />}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" onClick={() => setPeriod((x) => shiftPeriod(x, -1))}><ChevronLeft className="h-4 w-4" /></Button>
        <Input type="month" className="w-44" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} />
        <Button variant="outline" size="icon" onClick={() => setPeriod((x) => shiftPeriod(x, 1))}><ChevronRight className="h-4 w-4" /></Button>
        <span className="inline-block text-sm font-medium first-letter:uppercase text-gray-700">{monthLabel(period)}</span>
        {p && <StatusPill map={RUN_STATUS} value={status} />}
      </div>

      <ol className="mb-6 grid grid-cols-4 gap-2">
        {STEPS.map((s, i) => (
          <li key={s} className={cn('rounded-lg border px-3 py-2 text-sm', i < step || (i === 3 && step === 3) ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : i === step ? 'border-blue-300 bg-blue-50 font-semibold text-blue-800' : 'bg-white text-gray-500')}>
            <span className="mr-1.5 font-bold">{i + 1}.</span>{s}
          </li>
        ))}
      </ol>

      {p && !p.settings_validated && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle className="h-5 w-5 shrink-0" />Taux sociaux et barème IR non validés par un comptable : vérifiez les montants. <Link to="/admin/rh/parametres" className="font-medium underline">Paramètres</Link>
        </div>
      )}
      {p && future && status === 'BROUILLON' && (
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">Ce mois n'est pas terminé : l'aperçu ne compte que les jours écoulés. Validez la paie une fois le mois clos.</div>
      )}

      {!p ? <Skeleton className="h-72 rounded-xl" /> : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="Net à payer" value={fcfa(p.totals.net)} tone="green" icon={<Wallet className="h-5 w-5" />} sub={`${p.totals.employees} bulletin(s)${p.totals.excluded ? ` · ${p.totals.excluded} exclu(s)` : ''}`} />
            <Kpi label="Salaires bruts" value={fcfa(p.totals.gross)} />
            <Kpi label="Coût employeur" value={fcfa(p.totals.employer_cost)} tone="blue" sub={p.totals.employer_charges != null ? `dont ${fcfa(p.totals.employer_charges)} de charges patronales` : undefined} />
            <Kpi label="Avances retenues" value={fcfa(p.totals.advances || 0)} tone="violet"
              sub={p.totals.by_method ? Object.entries(p.totals.by_method).map(([k, n]) => `${n} ${PAY_METHODS[k as PayMethod] || k}`).join(' · ') : undefined} />
          </div>

          <div className="mb-4 flex flex-wrap justify-end gap-2">
            {status === 'BROUILLON' && (
              <Button disabled={busy || !p.employees.some((e) => e.ready)} onClick={() => act(() => rhSend('POST', `/payroll/${company}/${period}/validate`), 'Paie validée : bulletins figés')}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Valider la paie
              </Button>
            )}
            {status === 'VALIDEE' && (
              <>
                <Button variant="outline" onClick={() => setReopen(true)}><RotateCcw className="mr-2 h-4 w-4" />Rouvrir</Button>
                <Button onClick={() => setPayOpen(true)}><Wallet className="mr-2 h-4 w-4" />Marquer comme payée</Button>
              </>
            )}
            {status === 'PAYEE' && <span className="text-sm text-emerald-700">Payée le {dateFr(p.run?.paid_at)}</span>}
          </div>

          <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead className="border-b bg-gray-50 text-left text-xs uppercase text-gray-500">
                <tr><th className="px-4 py-3">Employé</th><th className="px-4 py-3 text-right">Brut</th><th className="px-4 py-3 text-right">Retenues</th><th className="px-4 py-3 text-right">Net</th><th className="px-4 py-3">Contrôles</th><th /></tr>
              </thead>
              <tbody className="divide-y">
                {p.employees.map((e) => {
                  const key = e.id || e.employee_id;
                  return (
                    <Fragment key={key}>
                      <tr className={cn(!e.ready && 'bg-red-50/40')}>
                        <td className="px-4 py-3">
                          <Link to={`/admin/rh/employes/${e.employee_id}`} className="font-medium text-gray-900 hover:underline">{e.first_name} {e.last_name}</Link>
                          <p className="text-xs text-gray-500">{[e.position, e.number || e.matricule, PAY_METHODS[e.pay_method]].filter(Boolean).join(' · ')}</p>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{num(e.gross)}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-red-700">{Number(e.deductions) ? `−${num(e.deductions)}` : '—'}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">{num(e.net)}</td>
                        <td className="max-w-xs px-4 py-3 text-xs">
                          {e.blockers.map((b) => <p key={b} className="font-medium text-red-700">✕ {b}</p>)}
                          {(e.warnings || []).map((w) => <p key={w} className="text-amber-700">⚠ {w}</p>)}
                          {e.ready && !e.blockers.length && !(e.warnings || []).length && <span className="text-emerald-700">✓ OK</span>}
                          {e.sent_at && <p className="text-emerald-700">Envoyé sur WhatsApp</p>}
                          {e.send_error && <p className="text-red-700">Envoi : {e.send_error}</p>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {e.id && <Button size="sm" variant="ghost" onClick={() => openRhPdf(`/payslips/${e.id}/pdf`).catch((x) => toast.error(errMsg(x)))}><FileDown className="h-4 w-4" /></Button>}
                          {e.id && status === 'PAYEE' && (
                            <Button size="sm" variant="ghost" onClick={() => act(() => rhSend('POST', `/payslips/${e.id}/send`), 'Bulletin envoyé')}><Send className="h-4 w-4" /></Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => setOpen(open === key ? null : key)}><ChevronDown className={cn('h-4 w-4 transition-transform', open === key && 'rotate-180')} /></Button>
                        </td>
                      </tr>
                      {open === key && (
                        <tr>
                          <td colSpan={6} className="bg-gray-50 px-4 py-3">
                            <table className="w-full text-xs">
                              <thead className="text-left text-gray-500"><tr><th className="py-1">Rubrique</th><th>Base</th><th>Taux</th><th className="text-right">Gain</th><th className="text-right">Retenue</th><th className="text-right">Patronal</th></tr></thead>
                              <tbody>
                                {e.lines.map((l, i) => (
                                  <tr key={i} className="border-t border-gray-200">
                                    <td className="py-1">{l.label}</td>
                                    <td>{typeof l.base === 'number' ? num(l.base) : l.base ?? ''}</td>
                                    <td>{typeof l.rate === 'number' ? num(l.rate) : l.rate ?? ''}</td>
                                    <td className={cn('text-right tabular-nums', l.gain < 0 && 'text-red-700')}>{l.gain ? num(l.gain) : ''}</td>
                                    <td className="text-right tabular-nums">{l.retenue ? num(l.retenue) : ''}</td>
                                    <td className="text-right tabular-nums text-gray-500">{l.employer ? num(l.employer) : ''}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {p.employees.length === 0 && <p className="py-8 text-center text-sm text-gray-500">Aucun employé concerné par ce mois.</p>}
          </div>
        </>
      )}

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Paie de {monthLabel(period)} versée</DialogTitle>
            <DialogDescription>Les avances retenues sont soldées d'autant et chaque employé reçoit son bulletin sur WhatsApp.</DialogDescription>
          </DialogHeader>
          <Field label="Date du versement"><Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></Field>
          <Field label="Mode de paiement">
            <NativeSelect value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="">Celui de chaque employé</option>
              {Object.entries(PAY_METHODS).map(([k, l]) => <option key={k} value={k}>{l} pour tous</option>)}
            </NativeSelect>
          </Field>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={send} onCheckedChange={(v) => setSend(!!v)} />Envoyer les bulletins sur WhatsApp</label>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPayOpen(false)}>Annuler</Button>
            <Button onClick={pay} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirmer — {p ? fcfa(p.totals.net) : ''}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReasonDialog
        open={reopen} onOpenChange={setReopen} minLength={0} label="Commentaire" title="Rouvrir la paie"
        description="Les bulletins sont supprimés et recalculés à partir des données actuelles. Possible tant que la paie n'est pas payée." confirm="Rouvrir"
        onConfirm={async () => { await rhSend('POST', `/payroll/${company}/${period}/reopen`); toast.success('Paie rouverte'); load(); }}
      />
    </div>
  );
}
