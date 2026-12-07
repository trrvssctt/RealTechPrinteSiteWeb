import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Download, Eye, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import { PAY_METHODS, monthLabel } from '@/lib/rh';
import { pGet, pPdf, type PortalSlip } from '@/lib/portail';
import { PCard, PTitle, usePortal } from './PortailLayout';

export default function PortailBulletins() {
  const { me } = usePortal();
  const [list, setList] = useState<PortalSlip[] | null>(null);
  const [year, setYear] = useState<string>('');

  useEffect(() => {
    pGet<PortalSlip[]>('/payslips').then((l) => { setList(l); setYear(l[0]?.period.slice(0, 4) || ''); }).catch((e) => toast.error(errMsg(e)));
  }, []);

  const open = (p: PortalSlip, download = false) =>
    pPdf(`/payslips/${p.id}/pdf`, `Bulletin-${p.period}.pdf`, download).catch((e) => toast.error(errMsg(e)));

  const years = [...new Set((list || []).map((p) => p.period.slice(0, 4)))];
  const shown = (list || []).filter((p) => p.period.startsWith(year));
  const [last, ...rest] = list || [];

  return (
    <div>
      <PTitle icon={FileText} title="Mes bulletins de paie" subtitle="Consultez et téléchargez vos bulletins en PDF"
        action={years.length > 1 ? (
          <select className="rounded-lg border bg-white px-3 py-2 text-sm" value={year} onChange={(e) => setYear(e.target.value)}>
            {years.map((y) => <option key={y} value={y}>Année {y}</option>)}
          </select>
        ) : undefined} />

      {list?.length === 0 && <PCard><p className="py-6 text-center text-sm text-gray-500">Aucun bulletin pour le moment. Il apparaîtra ici dès la validation de votre première paie.</p></PCard>}

      {last && year === last.period.slice(0, 4) && (
        <PCard className="mb-5 bg-gradient-to-br from-[#0B57D0] to-[#1E3A8A] text-white">
          <p className="text-sm first-letter:uppercase text-blue-100">Dernier bulletin · {monthLabel(last.period)}</p>
          <p className="mt-1 text-3xl font-bold">{fcfa(last.net)}</p>
          <p className="text-sm text-blue-100">Net à payer{last.paid_at ? ` · versé le ${dateFr(last.paid_at, { day: 'numeric', month: 'short' })} par ${PAY_METHODS[me.pay_method]}` : ' · paiement en cours'}</p>
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" onClick={() => open(last)}><Eye className="mr-2 h-4 w-4" />Voir</Button>
            <Button variant="secondary" onClick={() => open(last, true)}><Download className="mr-2 h-4 w-4" />Télécharger le PDF</Button>
          </div>
        </PCard>
      )}

      {shown.filter((p) => p !== last).length > 0 && (
        <PCard>
          <h2 className="mb-2 font-semibold">Historique {year} · {shown.length} bulletin(s)</h2>
          <div className="divide-y">
            {(year === last?.period.slice(0, 4) ? rest.filter((p) => p.period.startsWith(year)) : shown).map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 py-3">
                <div>
                  <p className="font-semibold first-letter:uppercase">{monthLabel(p.period)}</p>
                  <p className="text-sm text-gray-500">Net : {fcfa(p.net)} · {p.paid_at ? 'payé' : 'en cours de paiement'}</p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => open(p)} aria-label="Voir"><Eye className="h-4 w-4" /></Button>
                  <Button size="sm" variant="outline" onClick={() => open(p, true)}><Download className="mr-1 h-4 w-4" />PDF</Button>
                </div>
              </div>
            ))}
          </div>
        </PCard>
      )}
    </div>
  );
}
