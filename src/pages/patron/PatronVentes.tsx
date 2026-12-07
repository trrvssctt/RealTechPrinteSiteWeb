import { useEffect, useState } from 'react';
import { BarChart3, FileDown, HandCoins, Loader2, Receipt, Users, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { fcfa, todayIso } from '@/lib/immo';
import { openPdfBlob } from '@/lib/native';
import { mGet, payLabel, pct, type Overview } from '@/lib/patron';
import { Card, CardTitle, Muted, PageTitle, Trend } from './PatronLayout';

const dayShort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');

export default function PatronVentes() {
  const [date, setDate] = useState(todayIso());
  const [ov, setOv] = useState<Overview | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    setOv(null);
    mGet<{ data: Overview }>(`/overview?date=${date}`).then((r) => setOv(r.data)).catch((e) => toast.error(e.message));
  }, [date]);

  useEffect(() => {
    if (ov && window.location.hash === '#recouvrer') document.getElementById('recouvrer')?.scrollIntoView({ behavior: 'smooth' });
  }, [ov]);

  const pdf = async () => {
    setPdfBusy(true);
    try {
      const r = await apiFetch(`/api/admin/whatsapp/report.pdf?date=${date}`);
      if (!r.ok) throw new Error('Rapport indisponible');
      await openPdfBlob(await r.blob(), `Point-du-jour-${date}.pdf`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPdfBusy(false);
    }
  };

  const j = ov?.realtech.jour;
  const week = ov?.realtech.semaine || [];
  const max = Math.max(1, ...week.map((w) => w.ca));

  return (
    <div className="flex flex-col gap-3">
      <PageTitle
        title="Ventes"
        subtitle="RealTech Print"
        right={<input type="date" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} className="rounded-lg border border-[#E4E7EC] bg-white px-2 py-1 text-xs" />}
      />
      {!ov || !j ? (
        <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
      ) : (
        <>
          <Card>
            <CardTitle icon={BarChart3} tone="green" title="Chiffre d'affaires du jour" />
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-[26px] font-bold">{fcfa(j.ventes.ca)}</span>
              <Trend value={pct(j.ventes.ca, week[week.length - 2]?.ca ?? 0)} suffix=" vs veille" />
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat label="Produits" value={fcfa(j.ventes.ca_produits)} />
              <Stat label="Services" value={fcfa(j.ventes.ca_services)} />
              <Stat label="Marge" value={fcfa(j.ventes.marge)} />
            </div>
            <Muted>{j.ventes.nb} vente{j.ventes.nb > 1 ? 's' : ''} · {j.ventes.en_attente} en attente · {j.ventes.annulees} annulée{j.ventes.annulees > 1 ? 's' : ''}</Muted>
          </Card>

          <Card>
            <CardTitle icon={BarChart3} tone="blue" title="7 derniers jours" />
            <div className="flex h-32 items-end gap-1.5" role="img" aria-label="Chiffre d'affaires des 7 derniers jours">
              {week.map((w) => (
                <div key={w.date} className="flex flex-1 flex-col items-center justify-end gap-1">
                  <div title={`${w.date} : ${fcfa(w.ca)}`} className={`w-full rounded-t ${w.date === date ? 'bg-[#0B57D0]' : 'bg-[#BFD3F8]'}`} style={{ height: `${Math.max(2, Math.round((w.ca / max) * 96))}px` }} />
                  <span className="text-[10px] capitalize text-[#5B6472]">{dayShort(w.date)}</span>
                </div>
              ))}
            </div>
            <div className="flex justify-between">
              <Muted>Semaine : {fcfa(week.reduce((s, w) => s + w.ca, 0))}</Muted>
              <Muted>Mois : {fcfa(ov.realtech.mois.ca)}</Muted>
            </div>
          </Card>

          <Card>
            <CardTitle icon={Wallet} tone="green" title="Encaissements" />
            <span className="text-xl font-bold">{fcfa(j.encaissements.total)}</span>
            <Muted>Ventes du jour {fcfa(j.encaissements.ventes_du_jour)} · recouvré sur anciennes ventes {fcfa(j.encaissements.recouvre)}</Muted>
            {j.encaissements.par_moyen.map((m) => <Line key={m.moyen} k={payLabel(m.moyen)} v={fcfa(m.montant)} />)}
          </Card>

          <Card className="scroll-mt-20" >
            <div id="recouvrer" />
            <CardTitle icon={HandCoins} tone="red" title="À recouvrer" />
            <span className="text-xl font-bold text-[#B42318]">{fcfa(j.recouvrement.montant)}</span>
            <Muted>{j.recouvrement.nb} vente{j.recouvrement.nb > 1 ? 's' : ''} avec un acompte, pas encore soldée{j.recouvrement.nb > 1 ? 's' : ''}</Muted>
            {j.recouvrement.top.map((t, i) => (
              <div key={i} className="flex items-center justify-between gap-2 border-t border-[#F2F4F7] pt-2 text-sm">
                <div className="min-w-0">
                  <p className="m-0 truncate font-medium">{t.client}</p>
                  <Muted>Payé {fcfa(t.paye)} sur {fcfa(t.total)}</Muted>
                </div>
                <span className="shrink-0 font-semibold text-[#B42318]">{fcfa(t.reste)}</span>
              </div>
            ))}
          </Card>

          <Card>
            <CardTitle icon={Receipt} tone="gold" title="Dépenses du jour" />
            <span className="text-xl font-bold">{fcfa(j.depenses.total)}</span>
            {j.depenses.par_categorie.map((d) => <Line key={d.categorie} k={`${d.categorie} (${d.nb})`} v={fcfa(d.montant)} />)}
            {j.depenses.en_attente.nb > 0 && <Muted>{j.depenses.en_attente.nb} en attente de validation · {fcfa(j.depenses.en_attente.montant)}</Muted>}
            <div className="flex justify-between border-t border-[#F2F4F7] pt-2 text-sm font-semibold">
              <span>Solde de caisse du jour</span><span>{fcfa(j.solde_caisse)}</span>
            </div>
          </Card>

          {j.employes.length > 0 && (
            <Card>
              <CardTitle icon={Users} tone="violet" title="Par employé" />
              {j.employes.map((e) => (
                <div key={e.employe} className="flex items-center justify-between text-sm">
                  <span className="truncate">{e.employe}</span>
                  <span className="text-right text-xs text-[#5B6472]">{e.ventes} vente{e.ventes > 1 ? 's' : ''} · <b className="text-[#101828]">{fcfa(e.montant_ventes)}</b></span>
                </div>
              ))}
            </Card>
          )}

          <button onClick={pdf} disabled={pdfBusy} className="flex items-center justify-center gap-2 rounded-xl bg-[#0B57D0] py-3 text-sm font-semibold text-white disabled:opacity-60">
            {pdfBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} Point du jour en PDF
          </button>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg bg-[#F9FAFB] p-2"><p className="m-0 text-[11px] text-[#5B6472]">{label}</p><p className="m-0 text-xs font-semibold">{value}</p></div>;
}

function Line({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between text-sm"><span className="text-[#475467]">{k}</span><span className="font-medium tabular-nums">{v}</span></div>;
}
