// S5 · Dépenses des employés · S9 · Dépenses par employé (export PDF pour la compta)
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BarChart3, Download, Loader2, Receipt, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { downloadHtmlAsPdf } from '@/lib/invoicePdf';
import { sGet, whenLabel, type ExpenseList, type ExpenseSummary } from '@/lib/supervision';
import { ExpenseStatus } from '@/pages/equipe/depenses/tiles';
import { TILE_LOOK } from '@/pages/equipe/depenses/tiles';
import { Card } from '../PatronLayout';
import { TopBar } from '../PatronAchats';
import { Avatar, Chips, F, Spinner } from './ui';

type Status = 'pending' | 'valid' | 'rejected';

export default function PatronDepenses() {
  const [sp, setSp] = useSearchParams();
  const status = (['pending', 'valid', 'rejected'].includes(sp.get('statut') || '') ? sp.get('statut') : 'pending') as Status;
  const user = sp.get('user') || '';
  const [data, setData] = useState<ExpenseList | null>(null);
  useEffect(() => {
    setData(null);
    sGet<ExpenseList>(`/expenses?status=${status}${user ? `&user=${user}` : ''}`).then(setData).catch((e) => toast.error(errMsg(e)));
  }, [status, user]);
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const month = new Date().toLocaleDateString('fr-FR', { month: 'long' });

  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Dépenses des employés" back="/patron/equipe"
        right={<Link to="/patron/depenses/par-employe" aria-label="Par employé" className="flex h-10 w-10 items-center justify-center text-[#101828]"><BarChart3 className="h-5 w-5" /></Link>} />
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#EEF0F4] p-1">
        {([['pending', `À vérifier${data?.pending ? ` · ${data.pending}` : ''}`], ['valid', 'Validées'], ['rejected', 'Refusées']] as [Status, string][]).map(([id, label]) => (
          <button key={id} onClick={() => set('statut', id === 'pending' ? '' : id)}
            className={cn('rounded-lg py-2.5 text-sm font-semibold', status === id ? 'bg-white text-[#101828] shadow-sm' : 'text-[#5B6472]')}>{label}</button>
        ))}
      </div>
      {!data ? <Spinner /> : (
        <>
          <Card className="flex-row items-end justify-between">
            <div><p className="m-0 text-sm text-[#5B6472]">À vérifier</p><p className="m-0 text-[28px] font-bold leading-tight">{F(data.pending_total)}</p></div>
            <div className="text-right"><p className="m-0 text-xs text-[#5B6472]">dépensé en {month}</p><p className="m-0 text-lg font-bold">{F(data.month_total)}</p></div>
          </Card>
          {data.people.length > 1 || user ? (
            <Chips value={user} onChange={(v) => set('user', v)} options={[['', 'Tous'], ...data.people.map((p) => [p.user_id, p.first_name] as [string, string])]} />
          ) : null}
          {data.rows.length === 0 && <Card className="items-center py-8 text-center text-sm text-[#5B6472]">{status === 'pending' ? 'Aucune dépense à vérifier.' : 'Aucune dépense ici.'}</Card>}
          {data.rows.map((d) => (
            <Link key={d.id} to={`/patron/depenses/${d.id}`} className="no-underline">
              <Card className="flex-row gap-3 text-[#101828]">
                {d.receipt_url ? (
                  <img src={d.receipt_url} alt="Reçu" className="h-14 w-14 shrink-0 rounded-lg bg-[#344054] object-cover" />
                ) : (
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-dashed border-[#F04438] bg-[#FEF3F2] text-[#B42318]"><X className="h-6 w-6" /></span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="m-0 font-bold leading-snug">{d.description}</p>
                    <span className="shrink-0 font-bold">{F(d.amount)}</span>
                  </div>
                  <p className="m-0 text-sm text-[#5B6472]">
                    {d.employee || 'Employé'} · {whenLabel(d.created_at)} · {d.paid_with === 'perso' ? 'son argent' : 'caisse'}
                    {!d.receipt_url && d.no_receipt_reason ? ` · « ${d.no_receipt_reason} »` : ''}
                  </p>
                  {d.statut === 'rejete' && d.commentaire_admin && <p className="m-0 text-sm text-[#B42318]">« {d.commentaire_admin} »</p>}
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                    {!d.receipt_url ? <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEE4E2] px-2.5 py-0.5 text-xs font-semibold text-[#B42318]"><span className="h-1.5 w-1.5 rounded-full bg-current" />Sans reçu</span> : <span />}
                    <ExpenseStatus statut={d.statut} />
                  </div>
                </div>
              </Card>
            </Link>
          ))}
        </>
      )}
    </div>
  );
}

// ─── S9 · Dépenses par employé ──────────────────────────────────────────────
type Period = 'month' | 'prev' | 'year';
const monthName = (ym: string) => new Date(`${ym}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function PatronDepensesParEmploye() {
  const [period, setPeriod] = useState<Period>('month');
  const [d, setD] = useState<ExpenseSummary | null>(null);
  const [pdf, setPdf] = useState(false);
  useEffect(() => { setD(null); sGet<ExpenseSummary>(`/expenses/summary?period=${period}`).then(setD).catch((e) => toast.error(errMsg(e))); }, [period]);
  const now = new Date();
  const thisMonth = cap(now.toLocaleDateString('fr-FR', { month: 'long' }));
  const prevMonth = cap(new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString('fr-FR', { month: 'long' }));
  const label = !d ? '' : period === 'year' ? `l'année ${d.month.slice(0, 4)}` : monthName(d.month);
  const prevLabel = !d ? '' : period === 'year' ? `${d.prev_month.slice(0, 4)}` : monthName(d.prev_month).split(' ')[0];
  const trend = d && d.prev_total > 0 ? Math.round(((d.total - d.prev_total) / d.prev_total) * 100) : null;

  const exportPdf = async () => {
    if (!d) return;
    setPdf(true);
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const rows = d.per.map((p) => `<tr><td><b>${esc(p.name)}</b>${p.no_receipt ? ` <span style="color:#B42318">(${p.no_receipt} sans reçu)</span>` : ''}<br><span style="color:#5B6472;font-size:11px">${p.categories.map((c) => `${esc(c.category)} ${F(c.total)}`).join(' · ')}</span></td><td style="text-align:right;font-weight:700">${F(p.total)}</td></tr>`).join('');
    const html = `<div style="font-family:Arial,sans-serif;padding:32px;color:#101828;width:720px">
      <h1 style="margin:0;font-size:22px">Dépenses des employés</h1>
      <p style="margin:4px 0 18px;color:#5B6472">RealTech · ${esc(cap(label))} · édité le ${new Date().toLocaleDateString('fr-FR')}</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr><th style="text-align:left;border-bottom:2px solid #101828;padding:6px 0">Employé</th><th style="text-align:right;border-bottom:2px solid #101828;padding:6px 0">Total</th></tr></thead>
        <tbody>${rows.replace(/<td/g, '<td style="padding:8px 0;border-bottom:1px solid #E4E7EC;vertical-align:top"')}</tbody>
        <tfoot><tr><td style="padding:10px 0;font-weight:700">Total équipe · ${d.count} dépense(s)</td><td style="text-align:right;font-weight:700;font-size:16px">${F(d.total)}</td></tr></tfoot>
      </table>
      <p style="margin-top:14px;color:#5B6472;font-size:12px">${d.no_receipt} dépense(s) sans reçu · ${d.rejected} refusée(s), non comptées dans le total.</p>
    </div>`;
    try { await downloadHtmlAsPdf(html, `depenses-employes-${d.month}.pdf`); } catch (e) { toast.error(errMsg(e)); } finally { setPdf(false); }
  };

  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Dépenses par employé" back="/patron/depenses" />
      <Chips<Period> value={period} onChange={setPeriod} options={[['month', thisMonth], ['prev', prevMonth], ['year', 'Année']]} />
      {!d ? <Spinner /> : (
        <>
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="m-0 text-sm text-[#5B6472]">Dépensé par l'équipe</p>
                <p className="m-0 text-[30px] font-bold leading-tight">{F(d.total)}</p>
                <p className="m-0 text-sm text-[#5B6472]">{trend === null ? `Rien à comparer avec ${prevLabel}` : `${trend > 0 ? '+' : ''}${trend} % par rapport à ${prevLabel}`}</p>
              </div>
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#FEF0E6] text-[#C2410C]"><Receipt className="h-6 w-6" /></span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[#EAF1FE] px-3 py-2.5 text-[#0B57D0]"><p className="m-0 text-lg font-bold">{d.count}</p><p className="m-0 text-xs">dépenses</p></div>
              <div className="rounded-xl bg-[#FEE4E2] px-3 py-2.5 text-[#B42318]"><p className="m-0 text-lg font-bold">{d.no_receipt}</p><p className="m-0 text-xs">sans reçu</p></div>
              <div className="rounded-xl bg-[#F2F4F7] px-3 py-2.5 text-[#344054]"><p className="m-0 text-lg font-bold">{d.rejected}</p><p className="m-0 text-xs">refusées</p></div>
            </div>
          </Card>
          <Card className="gap-0">
            <p className="m-0 border-b border-[#E4E7EC] pb-2 text-[17px] font-bold">Par employé</p>
            {d.per.length === 0 && <p className="m-0 py-6 text-center text-sm text-[#5B6472]">Aucune dépense sur la période.</p>}
            {d.per.map((p, i) => (
              <Link key={p.user_id} to={`/patron/depenses?statut=valid&user=${p.user_id}`} className={cn('flex flex-col gap-2 py-3.5 text-[#101828] no-underline', i > 0 && 'border-t border-[#F2F4F7]')}>
                <div className="flex items-center gap-3">
                  <Avatar name={p.name} className="h-10 w-10 text-sm" />
                  <span className="min-w-0 flex-1 truncate text-[16px] font-bold">{p.name}</span>
                  {p.no_receipt > 0 && <span className="shrink-0 rounded-full bg-[#FEE4E2] px-2 py-0.5 text-xs font-semibold text-[#B42318]">{p.no_receipt} sans reçu</span>}
                  <span className="shrink-0 text-[16px] font-bold">{F(p.total)}</span>
                </div>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-[#F2F4F7]" style={{ width: '100%' }}>
                  {p.categories.map((c) => <span key={c.category} className={TILE_LOOK[c.tile].bar} style={{ width: `${(c.total / Math.max(1, d.per[0].total)) * 100}%` }} />)}
                </div>
                <p className="m-0 text-sm text-[#5B6472]">{p.categories.map((c) => `${c.category} ${F(c.total)}`).join(' · ')}</p>
              </Link>
            ))}
          </Card>
          <button onClick={exportPdf} disabled={pdf || !d.per.length} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#0B57D0] bg-white text-[15px] font-semibold text-[#0B57D0] disabled:opacity-50">
            {pdf ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}Exporter en PDF pour la compta
          </button>
        </>
      )}
    </div>
  );
}
