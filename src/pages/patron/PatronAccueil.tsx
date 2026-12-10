import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Building2, ChevronRight, ClipboardCheck, Loader2, Package, RefreshCw, ShoppingCart, Truck, Users, Wallet } from 'lucide-react';
import { monthLabel, rhGet } from '@/lib/rh';
import { fcfa } from '@/lib/immo';
import { mGet, pct, type ActivityEvent, type Overview } from '@/lib/patron';
import { Card, CardTitle, Muted, PageTitle, Trend, usePatron } from './PatronLayout';
import { EventRow } from './PatronActivite';
import { achatsGet, type AchatsSummary } from '@/lib/achats';

interface RhDash {
  today: { total: number; present: number; late: number; absent: number; not_clocked: number; leave: number };
  pending: { total: number; leave: number; justification: number; overtime: number; advance: number; depense: number };
  expiring: { id: string; employee_id: string; first_name: string; last_name: string; end_date: string; days_left: number }[];
  next_payroll: { period: string; pay_day: string; done: boolean };
}

export default function PatronAccueil() {
  const { me, refreshUnread } = usePatron();
  const [ov, setOv] = useState<Overview | null>(null);
  const [feed, setFeed] = useState<ActivityEvent[]>([]);
  const [rh, setRh] = useState<RhDash | null>(null);
  const [achats, setAchats] = useState<AchatsSummary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true); setError('');
    Promise.all([
      mGet<{ data: Overview }>('/overview').then((r) => setOv(r.data)),
      mGet<{ data: ActivityEvent[] }>('/feed?limit=5').then((r) => setFeed(r.data)),
      rhGet<RhDash>('/dashboard').then(setRh).catch(() => setRh(null)),
      achatsGet<AchatsSummary>('/summary').then(setAchats).catch(() => setAchats(null)),
    ])
      .catch((e) => setError(e.message))
      .finally(() => { setLoading(false); refreshUnread(); });
  }, [refreshUnread]);

  useEffect(() => { load(); }, [load]);

  const today = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' });
  const firstName = (me.name || '').split(' ')[0];

  if (!ov) {
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-sm text-[#5B6472]">
        {error ? <><p>{error}</p><button onClick={load} className="font-semibold text-[#0B57D0]">Réessayer</button></> : <Loader2 className="h-6 w-6 animate-spin" />}
      </div>
    );
  }

  const j = ov.realtech.jour;
  const week = ov.realtech.semaine;
  const yesterday = week[week.length - 2]?.ca ?? 0;
  const immo = ov.albouraq;
  const immoRate = immo && immo.month.expected > 0 ? Math.round((immo.month.collected / immo.month.expected) * 100) : null;

  return (
    <div className="flex flex-col gap-3">
      <PageTitle
        subtitle={<span className="inline-block first-letter:uppercase">{today}</span>}
        title={`Bonjour ${firstName || ''}`.trim()}
        right={
          <button onClick={load} aria-label="Actualiser" className="rounded-full bg-[#DBEAFE] px-2.5 py-1 text-[11px] font-semibold text-[#1E40AF]">
            {loading ? <Loader2 className="inline h-3 w-3 animate-spin" /> : <RefreshCw className="inline h-3 w-3" />} Les 2 sociétés
          </button>
        }
      />


      {(rh || achats) && (() => {
        const items: [string, string, string][] = [];
        const a = achats?.orders;
        if (a?.to_validate) items.push(['/patron/achats?tab=commandes', `${a.to_validate} bon${a.to_validate > 1 ? 's' : ''} de commande à valider`, 'amber']);
        achats?.late_orders.slice(0, 2).forEach((o) => items.push([`/patron/achats/bon/${o.id}`, `Livraison en retard de ${o.days} j : ${o.supplier_name}`, 'red']));
        if (rh) {
        const p = rh.pending;
        if (p.leave) items.push(['/patron/valider', `${p.leave} demande${p.leave > 1 ? 's' : ''} de congé`, 'amber']);
        if (p.justification) items.push(['/patron/valider', `${p.justification} justification${p.justification > 1 ? 's' : ''} d'absence`, 'amber']);
        if (p.overtime) items.push(['/patron/valider', `${p.overtime} demande${p.overtime > 1 ? 's' : ''} d'heures sup.`, 'amber']);
        if (p.advance) items.push(['/patron/valider', `${p.advance} demande${p.advance > 1 ? 's' : ''} d'avance`, 'amber']);
        if (p.depense) items.push(['/patron/valider', `${p.depense} dépense${p.depense > 1 ? 's' : ''} à valider`, 'amber']);
        if (!rh.next_payroll.done) items.push(['/patron/rh/paie', `Paie de ${monthLabel(rh.next_payroll.period)} à lancer`, 'blue']);
        rh.expiring.slice(0, 3).forEach((c) => items.push([`/patron/rh/employe/${c.employee_id}`, `Contrat de ${c.first_name} ${c.last_name} : fin ${c.days_left <= 0 ? "aujourd'hui" : `dans ${c.days_left} j`}`, 'red']));
        }
        if (!items.length) return null;
        return (
          <Card className="gap-0 p-0">
            <div className="p-4 pb-2"><CardTitle icon={ClipboardCheck} tone="red" title="À faire aujourd'hui" /></div>
            {items.map(([to, label, tone], i) => (
              <Link key={i} to={to} className="flex items-center gap-2 border-t border-[#F2F4F7] px-4 py-2.5 text-sm text-[#101828] no-underline">
                <span className={tone === 'red' ? 'h-2 w-2 shrink-0 rounded-full bg-[#B42318]' : tone === 'blue' ? 'h-2 w-2 shrink-0 rounded-full bg-[#0B57D0]' : 'h-2 w-2 shrink-0 rounded-full bg-[#F79009]'} />
                <span className="flex-1">{label}</span><ChevronRight className="h-4 w-4 text-[#98A2B3]" />
              </Link>
            ))}
          </Card>
        );
      })()}
      <Card>
        <CardTitle icon={ShoppingCart} tone="green" title="Ventes du jour" action={<Link to="/patron/ventes" className="text-xs font-semibold text-[#0B57D0] no-underline">Détail</Link>} />
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-[26px] font-bold">{fcfa(j.ventes.ca)}</span>
          <Trend value={pct(j.ventes.ca, yesterday)} suffix=" vs hier" />
        </div>
        <Muted>
          {j.ventes.nb} vente{j.ventes.nb > 1 ? 's' : ''}
          {j.ventes.en_attente > 0 && ` · ${j.ventes.en_attente} en attente`}
          {j.ventes.annulees > 0 && ` · ${j.ventes.annulees} annulée${j.ventes.annulees > 1 ? 's' : ''}`}
        </Muted>
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Card className="gap-1 p-3">
          <Muted>Encaissé aujourd'hui</Muted>
          <span className="text-lg font-bold">{fcfa(j.encaissements.total)}</span>
          <Muted>dont recouvré {fcfa(j.encaissements.recouvre)}</Muted>
        </Card>
        <Link to="/patron/ventes#recouvrer" className="no-underline">
          <Card className="h-full gap-1 p-3">
            <Muted>À recouvrer</Muted>
            <span className="text-lg font-bold text-[#B42318]">{fcfa(j.recouvrement.montant)}</span>
            <Muted>{j.recouvrement.nb} vente{j.recouvrement.nb > 1 ? 's' : ''} non soldée{j.recouvrement.nb > 1 ? 's' : ''}</Muted>
          </Card>
        </Link>
      </div>

      {rh && rh.today.total > 0 && (
        <Link to="/patron/rh/pointage" className="no-underline">
          <Card>
            <CardTitle icon={Users} tone="blue" title="RH aujourd'hui" action={<span className="text-xs font-semibold text-[#0B57D0]">Pointage</span>} />
            <div className="grid grid-cols-4 gap-2 text-center">
              <div><p className="m-0 text-xl font-bold text-[#15803D]">{rh.today.present}</p><Muted>Présents</Muted></div>
              <div><p className="m-0 text-xl font-bold text-[#C2410C]">{rh.today.late}</p><Muted>Retards</Muted></div>
              <div><p className="m-0 text-xl font-bold text-[#B42318]">{rh.today.absent + rh.today.not_clocked}</p><Muted>Non pointés</Muted></div>
              <div><p className="m-0 text-xl font-bold text-[#6D28D9]">{rh.today.leave}</p><Muted>Congé</Muted></div>
            </div>
          </Card>
        </Link>
      )}

      {immo && (
        <Card>
          <CardTitle icon={Building2} tone="gold" title="Loyers · Al Bouraq" action={<Link to="/patron/immobilier" className="text-xs font-semibold text-[#0B57D0] no-underline">Immobilier</Link>} />
          <div className="grid grid-cols-2 gap-2">
            <div><Muted>Attendu ce mois</Muted><p className="m-0 font-bold">{fcfa(immo.month.expected)}</p></div>
            <div><Muted>Encaissé</Muted><p className="m-0 font-bold text-[#15803D]">{fcfa(immo.month.collected)}</p></div>
          </div>
          {immoRate !== null && (
            <div className="h-2 overflow-hidden rounded-full bg-[#F2F4F7]"><div className="h-full rounded-full bg-[#15803D]" style={{ width: `${Math.min(immoRate, 100)}%` }} /></div>
          )}
          <div className="flex items-center justify-between">
            <Muted>{immoRate !== null ? `${immoRate} % encaissé · ` : ''}{immo.occupancy.occupied}/{immo.occupancy.units} lots occupés</Muted>
            {immo.arrears.total > 0 && <Link to="/patron/immobilier#impayes" className="text-xs font-semibold text-[#B42318] no-underline">Impayés : {fcfa(immo.arrears.total)}</Link>}
          </div>
        </Card>
      )}

      <Card>
        <CardTitle icon={Wallet} tone="blue" title="Ce mois-ci · RealTech" />
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-xl font-bold">{fcfa(ov.realtech.mois.ca)}</span>
          <Trend value={pct(ov.realtech.mois.ca, ov.realtech.mois.ca_prec)} suffix=" vs mois dernier" />
        </div>
        <Muted>{ov.realtech.mois.nb} ventes depuis le 1er · dépenses du jour {fcfa(j.depenses.total)} · caisse du jour {fcfa(j.solde_caisse)}</Muted>
      </Card>

      {achats && (achats.orders.sent + achats.orders.partial + achats.orders.to_validate > 0 || achats.due.total > 0) && (
        <Card>
          <CardTitle icon={Truck} tone="violet" title="Achats" action={<Link to="/patron/achats" className="text-xs font-semibold text-[#0B57D0] no-underline">Ouvrir</Link>} />
          <div className="grid grid-cols-2 gap-2 text-sm">
            {([
              ['À valider', achats.orders.to_validate, '/patron/achats?tab=commandes', achats.orders.to_validate ? 'text-[#B54708]' : ''],
              ['Livraisons aujourd\'hui', achats.orders.expected_today, '/patron/achats?tab=commandes', ''],
              ['En retard', achats.orders.late, '/patron/achats?tab=commandes', achats.orders.late ? 'text-[#B42318]' : ''],
              ['Ruptures', achats.stock.out_of_stock, '/patron/achats?tab=stock', achats.stock.out_of_stock ? 'text-[#B42318]' : ''],
            ] as const).map(([label, n, to, tone]) => (
              <Link key={label} to={to} className="rounded-lg bg-[#F8FAFC] px-3 py-2 text-[#101828] no-underline">
                <span className={`block text-xl font-bold ${tone}`}>{n}</span><Muted>{label}</Muted>
              </Link>
            ))}
          </div>
          {achats.due.total > 0 && (
            <Link to="/patron/achats?tab=fournisseurs" className="flex items-center justify-between rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm text-[#B42318] no-underline">
              <span>Dû à {achats.due.suppliers} fournisseur{achats.due.suppliers > 1 ? 's' : ''}</span><b>{fcfa(achats.due.total)}</b>
            </Link>
          )}
        </Card>
      )}

      {ov.realtech.stock_bas.length > 0 && (
        <Card>
          <CardTitle icon={Package} tone="red" title="Stock bas" action={<Link to="/patron/achats?tab=stock" className="text-xs font-semibold text-[#0B57D0] no-underline">Commander</Link>} />
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {ov.realtech.stock_bas.slice(0, 4).map((p) => (
              <li key={p.id} className="flex items-center justify-between text-sm">
                <span className="truncate">{p.name}</span>
                <span className={p.stock === 0 ? 'font-semibold text-[#B42318]' : 'font-semibold text-[#B54708]'}>
                  {p.stock === 0 ? 'Rupture' : `${p.stock} restant${p.stock > 1 ? 's' : ''}`}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="gap-0 p-0">
        <div className="p-4 pb-2"><CardTitle icon={AlertTriangle} tone="violet" title="Dernière activité" action={<Link to="/patron/activite" className="text-xs font-semibold text-[#0B57D0] no-underline">Tout voir</Link>} /></div>
        {feed.length === 0 ? <p className="px-4 pb-4 text-sm text-[#5B6472]">Rien pour l'instant.</p> : feed.map((e) => <EventRow key={e.id} e={e} />)}
      </Card>
    </div>
  );
}
