import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Coins, FileWarning, FolderOpen, Send, Timer } from 'lucide-react';
import { dateFr } from '@/lib/immo';
import { REQ_STATUS, hours } from '@/lib/rh';
import { pGet, type PortalRequests } from '@/lib/portail';
import { StatusPill } from '@/components/rh/RhUi';
import { PCard, PTitle, usePortal } from './PortailLayout';
import { leaveTitle } from './PortailConges';

// Hub « Demandes » de la barre du bas (téléphone)
export default function PortailDemandes() {
  const [req, setReq] = useState<PortalRequests | null>(null);
  const base = usePortal()?.base || '/portail';
  useEffect(() => { pGet<PortalRequests>('/requests').then(setReq).catch(() => {}); }, []);

  const links = [
    { to: `${base}/justifier`, icon: FileWarning, label: 'Justifier une absence ou un retard', tone: 'bg-red-50 text-red-700' },
    { to: `${base}/heures-sup`, icon: Timer, label: 'Déclarer des heures supplémentaires', tone: 'bg-blue-50 text-blue-700' },
    { to: `${base}/avance`, icon: Coins, label: 'Demander une avance sur salaire', tone: 'bg-amber-50 text-amber-700' },
    { to: `${base}/documents`, icon: FolderOpen, label: 'Mon contrat et mes documents', tone: 'bg-violet-50 text-violet-700' },
  ];
  const all = req ? [
    ...req.leaves.map((l) => ({ id: l.id, at: l.created_at, title: leaveTitle(l), sub: l.start_date === l.end_date ? dateFr(l.start_date) : `${dateFr(l.start_date)} → ${dateFr(l.end_date)}`, status: l.status, note: l.decision_note })),
    ...req.overtime.map((o) => ({ id: o.id, at: o.created_at, title: `Heures sup · ${hours(o.approved_minutes ?? o.minutes)}`, sub: dateFr(o.day), status: o.status, note: o.decision_note })),
    ...req.advances.map((a) => ({ id: a.id, at: a.created_at, title: `Avance · ${Number(a.amount).toLocaleString('fr-FR')} FCFA`, sub: `${a.months} mois`, status: a.status, note: a.decision_note })),
    ...(req.staff || []).map((r) => ({
      id: r.id, at: r.created_at,
      title: r.kind === 'order_cancel' ? `Annulation · CMD-${r.entity_id.slice(0, 8).toUpperCase()}` : r.kind === 'product_delete' ? `Suppression · ${r.payload?.name || 'produit'}` : "Correction d'inventaire",
      sub: [r.payload?.client, r.reason].filter(Boolean).join(' · ') || '—', status: r.status, note: r.decision_note,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at)) : [];

  return (
    <div>
      <PTitle icon={Send} title="Mes demandes" subtitle="Envoyez une demande à la direction et suivez la réponse" />
      <div className="mb-5 space-y-2">
        {links.map((l) => (
          <Link key={l.to} to={l.to} className="flex items-center gap-3 rounded-2xl border bg-white p-4 no-underline">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${l.tone}`}><l.icon className="h-5 w-5" /></span>
            <span className="flex-1 font-semibold text-gray-900">{l.label}</span>
            <ChevronRight className="h-5 w-5 text-gray-400" />
          </Link>
        ))}
      </div>
      <PCard>
        <h2 className="mb-2 font-semibold">Historique</h2>
        <div className="divide-y">
          {all.map((r) => (
            <div key={r.id} className="py-3">
              <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{r.title}</p><StatusPill map={REQ_STATUS} value={r.status} /></div>
              <p className="text-xs text-gray-500">{r.sub} · envoyée le {dateFr(r.at, { day: 'numeric', month: 'short' })}</p>
              {r.status === 'REFUSEE' && r.note && <p className="text-xs text-red-700">Motif : {r.note}</p>}
            </div>
          ))}
          {req && all.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Aucune demande pour le moment.</p>}
        </div>
      </PCard>
    </div>
  );
}
