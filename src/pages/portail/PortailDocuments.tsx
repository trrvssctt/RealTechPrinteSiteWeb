import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { FileDown, FolderOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { dateFr, errMsg, fcfa } from '@/lib/immo';
import { CONTRACT_STATUS, CONTRACT_TYPES, todayDakar, type Contract } from '@/lib/rh';
import { pGet, pPdf } from '@/lib/portail';
import { StatusPill } from '@/components/rh/RhUi';
import { PCard, PTitle, usePortal } from './PortailLayout';

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3 py-2 text-sm"><span className="text-gray-500">{label}</span><span className="text-right font-semibold">{value}</span></div>;
}

export default function PortailDocuments() {
  const { me } = usePortal();
  const [list, setList] = useState<Contract[] | null>(null);
  useEffect(() => { pGet<Contract[]>('/contracts').then(setList).catch((e) => toast.error(errMsg(e))); }, []);

  const c = me.contract;
  const pdf = (x: { id: string; reference: string }) => pPdf(`/contracts/${x.id}/pdf`, `Contrat-${x.reference}.pdf`).catch((e) => toast.error(errMsg(e)));
  const trial = c?.trial_end ? (c.trial_end < todayDakar() ? 'Terminée' : `Jusqu'au ${dateFr(c.trial_end)}`) : 'Aucune';

  return (
    <div>
      <PTitle icon={FolderOpen} title="Mes documents et mon contrat" subtitle="Consultation seule. Pour toute correction, contactez l'administration." />
      <div className="grid gap-5 lg:grid-cols-2">
        <PCard>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold">Mon contrat</h2>
            {c && <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">{CONTRACT_TYPES[c.contract_type]} · {c.status === 'ACTIF' ? 'actif' : 'suspendu'}</span>}
          </div>
          {c ? (
            <>
              <div className="divide-y">
                <Row label="Poste" value={c.position || me.position || '—'} />
                <Row label="Service" value={me.department || '—'} />
                <Row label="Date d'embauche" value={dateFr(me.hire_date, { day: 'numeric', month: 'long', year: 'numeric' })} />
                <Row label="Début du contrat" value={dateFr(c.start_date)} />
                <Row label="Fin du contrat" value={c.end_date ? dateFr(c.end_date) : 'Indéterminée'} />
                <Row label="Temps de travail" value={`${Number(c.weekly_hours)} h / semaine`} />
                <Row label="Salaire de base" value={fcfa(c.base_salary)} />
                {(c.allowances || []).map((a) => <Row key={a.label} label={a.label} value={fcfa(a.amount)} />)}
                <Row label="Période d'essai" value={trial} />
              </div>
              <Button className="mt-4 w-full" variant="outline" onClick={() => pdf(c)}><FileDown className="mr-2 h-4 w-4" />Télécharger le contrat</Button>
            </>
          ) : <p className="text-sm text-gray-500">Aucun contrat en cours.</p>}
        </PCard>

        <PCard>
          <h2 className="mb-2 font-semibold">Mes contrats et avenants</h2>
          <div className="divide-y">
            {(list || []).map((x) => (
              <div key={x.id} className="flex items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <p className="font-semibold">{CONTRACT_TYPES[x.contract_type]} · {x.reference}</p>
                  <p className="text-xs text-gray-500">{dateFr(x.start_date)} → {x.end_date ? dateFr(x.end_date) : '…'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill map={CONTRACT_STATUS} value={x.status} />
                  <Button size="sm" variant="ghost" onClick={() => pdf(x)} aria-label="PDF"><FileDown className="h-4 w-4" /></Button>
                </div>
              </div>
            ))}
            {list?.length === 0 && <p className="py-4 text-sm text-gray-500">Aucun document.</p>}
          </div>
          <p className="mt-3 text-xs text-gray-500">Besoin d'une attestation de travail ? Demandez-la à l'administration.</p>
        </PCard>
      </div>
    </div>
  );
}
