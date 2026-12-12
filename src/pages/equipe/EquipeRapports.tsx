// Rapports (application des employés) : mêmes rapports que l'admin web
// (ventes, sorties de stock, dépenses), en PDF ou Excel, partagés depuis le téléphone.
import { useEffect, useState } from 'react';
import { CheckSquare, Download, FileSpreadsheet, FileText, Loader2, Square } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { API_BASE } from '@/lib/api';
import { errMsg } from '@/lib/immo';
import { portalToken } from '@/lib/portail';
import { buildReportHTML, type ReportData } from '@/lib/reportTemplate';
import { htmlToPdfBlob } from '@/lib/invoicePdf';
import { saveBlob } from '@/lib/equipeShare';
import { ECard, ETopBar } from './EquipeLayout';
import { btnPrimary } from './ventes/ui';

type Period = 'today' | 'yesterday' | 'month' | 'prev' | 'custom';
type Fmt = 'pdf' | 'xls'; // « xls » : valeur attendue par la base (fichier .xlsx)
type Report = { id: string; user_id: string | null; type_rapport: string; format_rapport: string; filename: string | null; parameters: { start?: string; end?: string } | string; created_at: string; user_name?: string | null; rows_count?: number };

const PERIODS: [Period, string][] = [['today', "Aujourd'hui"], ['yesterday', 'Hier'], ['month', 'Ce mois'], ['prev', 'Mois dernier'], ['custom', 'Autres dates']];
const TYPE_LABEL: Record<string, string> = { journalier: 'Journalier', mensuelle: 'Mensuel', annuelle: 'Annuel', personnalise: 'Personnalisé' };

// Date du téléphone (Dakar), au format AAAA-MM-JJ
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const frDay = (s?: string) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '');

function range(p: Period, from: string, to: string): { type: string; start: string; end: string } {
  const now = new Date();
  if (p === 'today') return { type: 'journalier', start: ymd(now), end: ymd(now) };
  if (p === 'yesterday') { const y = new Date(now); y.setDate(y.getDate() - 1); return { type: 'journalier', start: ymd(y), end: ymd(y) }; }
  if (p === 'month') return { type: 'mensuelle', start: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), end: ymd(now) };
  if (p === 'prev') return { type: 'mensuelle', start: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), end: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) };
  return { type: from === to ? 'journalier' : 'personnalise', start: from, end: to };
}

// Appels à l'API des rapports avec le jeton de l'application
async function rFetch(path: string, init?: RequestInit) {
  const r = await fetch(`${API_BASE}/api/admin/rapports${path}`, { ...init, headers: { Authorization: `Bearer ${portalToken() || ''}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || `Erreur ${r.status}`);
  }
  return r;
}

async function savePdf(report: Report, data: ReportData) {
  const html = buildReportHTML(data, { type: report.type_rapport, generatedBy: report.user_name, generatedAt: report.created_at });
  await saveBlob(await htmlToPdfBlob(html), `rapport_${report.type_rapport}_${String(report.created_at).slice(0, 10)}.pdf`);
}

async function saveFile(report: Report) {
  if (report.format_rapport === 'pdf') {
    const body = await (await rFetch(`/${report.id}/data`)).json();
    return savePdf(body.data, body.report_data);
  }
  if (!report.filename) throw new Error('Aucun fichier pour ce rapport');
  const blob = await (await rFetch(`/download/${report.filename}`)).blob();
  await saveBlob(blob, report.filename);
}

const paramsOf = (r: Report) => (typeof r.parameters === 'string' ? JSON.parse(r.parameters || '{}') : r.parameters || {});

export default function EquipeRapports() {
  const [period, setPeriod] = useState<Period>('today');
  const [from, setFrom] = useState(ymd(new Date()));
  const [to, setTo] = useState(ymd(new Date()));
  const [sources, setSources] = useState({ ventes: true, stock: true, depenses: true });
  const [fmt, setFmt] = useState<Fmt>('pdf');
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<Report[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const loadMine = async () => {
    try {
      const me = await (await fetch(`${API_BASE}/api/users/me`, { headers: { Authorization: `Bearer ${portalToken() || ''}` } })).json();
      const list: Report[] = (await (await rFetch('?limit=200')).json()).data || [];
      setMine(list.filter((r) => r.user_id === me.user?.id).slice(0, 15));
    } catch {
      setMine([]);
    }
  };
  useEffect(() => { loadMine(); }, []);

  const r = range(period, from, to);
  const noSource = !sources.ventes && !sources.stock && !sources.depenses;
  const badDates = period === 'custom' && (!from || !to || from > to);

  const generate = async () => {
    setBusy(true);
    try {
      const body = await (await rFetch('', {
        method: 'POST',
        body: JSON.stringify({ type_rapport: r.type, format_rapport: fmt, parameters: { start: r.start, end: r.end, sources } }),
      })).json();
      const report: Report = body.data;
      if (fmt === 'pdf' && body.report_data) await savePdf(report, body.report_data);
      else await saveFile(report);
      toast.success('Rapport prêt');
      loadMine();
    } catch (e) {
      toast.error(`Rapport impossible : ${errMsg(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const open = async (rep: Report) => {
    setOpening(rep.id);
    try { await saveFile(rep); } catch (e) { toast.error(errMsg(e)); } finally { setOpening(null); }
  };

  const Toggle = ({ k, label }: { k: keyof typeof sources; label: string }) => {
    const Icon = sources[k] ? CheckSquare : Square;
    return (
      <button type="button" onClick={() => setSources((s) => ({ ...s, [k]: !s[k] }))}
        className="flex items-center gap-3 border-b border-[#F2F4F7] py-3 text-left text-[17px] font-semibold last:border-0">
        <Icon className={cn('h-6 w-6', sources[k] ? 'text-[#0B57D0]' : 'text-[#98A2B3]')} />{label}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <ETopBar title="Rapports" subtitle="Ventes, sorties de stock, dépenses" back="/equipe/moi" />

      <ECard>
        <h2 className="m-0 text-[17px] font-semibold">Période</h2>
        <div className="flex flex-wrap gap-2">
          {PERIODS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => setPeriod(id)}
              className={cn('rounded-full border px-4 py-2 text-[15px] font-semibold', period === id ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#E4E7EC] bg-white text-[#344054]')}>{label}</button>
          ))}
        </div>
        {period === 'custom' ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm text-[#5B6472]">Du<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-[#D0D5DD] px-3 text-[16px] text-[#101828]" /></label>
            <label className="text-sm text-[#5B6472]">Au<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-[#D0D5DD] px-3 text-[16px] text-[#101828]" /></label>
          </div>
        ) : (
          <p className="m-0 text-sm text-[#5B6472]">{r.start === r.end ? frDay(r.start) : `Du ${frDay(r.start)} au ${frDay(r.end)}`}</p>
        )}
      </ECard>

      <ECard className="gap-0">
        <h2 className="m-0 mb-1 text-[17px] font-semibold">Contenu</h2>
        <Toggle k="ventes" label="Ventes" />
        <Toggle k="stock" label="Sorties de stock" />
        <Toggle k="depenses" label="Dépenses" />
      </ECard>

      <ECard>
        <h2 className="m-0 text-[17px] font-semibold">Format</h2>
        <div className="grid grid-cols-2 gap-2">
          {([['pdf', 'PDF', FileText], ['xls', 'Excel', FileSpreadsheet]] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" onClick={() => setFmt(id)}
              className={cn('flex h-14 items-center justify-center gap-2 rounded-2xl border-[1.5px] text-[17px] font-semibold', fmt === id ? 'border-[#0B57D0] bg-[#EAF1FE] text-[#0B57D0]' : 'border-[#E4E7EC] bg-white text-[#344054]')}>
              <Icon className="h-5 w-5" />{label}
            </button>
          ))}
        </div>
      </ECard>

      <ECard className="gap-0">
        <h2 className="m-0 mb-1 text-[17px] font-semibold">Mes derniers rapports</h2>
        {mine === null ? <Loader2 className="mx-auto my-4 h-5 w-5 animate-spin text-gray-400" />
          : mine.length === 0 ? <p className="m-0 py-2 text-sm text-[#5B6472]">Aucun rapport pour l'instant.</p>
          : mine.map((rep) => {
            const p = paramsOf(rep);
            return (
              <button key={rep.id} type="button" onClick={() => open(rep)} disabled={!!opening}
                className="flex items-center gap-3 border-b border-[#F2F4F7] py-3 text-left last:border-0">
                {rep.format_rapport === 'pdf' ? <FileText className="h-6 w-6 shrink-0 text-[#B42318]" /> : <FileSpreadsheet className="h-6 w-6 shrink-0 text-[#15803D]" />}
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{TYPE_LABEL[rep.type_rapport] || rep.type_rapport} · {rep.format_rapport === 'pdf' ? 'PDF' : 'Excel'}</span>
                  <span className="block text-sm text-[#5B6472]">{p.start === p.end ? frDay(p.start) : `${frDay(p.start)} → ${frDay(p.end)}`}</span>
                </span>
                {opening === rep.id ? <Loader2 className="h-5 w-5 animate-spin text-[#5B6472]" /> : <Download className="h-5 w-5 text-[#0B57D0]" />}
              </button>
            );
          })}
      </ECard>

      <div className="sticky bottom-[calc(57px+env(safe-area-inset-bottom))] z-10 -mx-4 border-t border-[#E4E7EC] bg-white px-4 py-3">
        <button className={cn(btnPrimary, 'w-full')} disabled={busy || noSource || badDates} onClick={generate}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
          {noSource ? 'Choisissez un contenu' : 'Générer le rapport'}
        </button>
      </div>
    </div>
  );
}
