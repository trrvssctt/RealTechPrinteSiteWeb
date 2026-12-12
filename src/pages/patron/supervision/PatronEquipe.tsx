// S1 · Mon équipe aujourd'hui · S2 · Activité d'un employé
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Banknote, ChevronRight, MessageCircle, Phone, Receipt, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { hm, sGet, type EmployeeActivity, type Range, type Team } from '@/lib/supervision';
import { Card } from '../PatronLayout';
import { TopBar } from '../PatronAchats';
import { Avatar, Chips, F, Feed, PresencePill, RANGES, Spinner, Stat } from './ui';

const waLink = (phone: string) => {
  let d = phone.replace(/\D/g, '');
  if (d.length === 9) d = `221${d}`;
  return `https://wa.me/${d}`;
};

export default function PatronEquipe() {
  const [range, setRange] = useState<Range>('day');
  const [t, setT] = useState<Team | null>(null);
  useEffect(() => { sGet<Team>(`/team?range=${range}`).then(setT).catch((e) => toast.error(errMsg(e))); }, [range]);
  const today = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h1 className="m-0 text-[26px] font-bold leading-tight">Mon équipe</h1>
        <p className="m-0 text-sm text-[#5B6472]">{today}{t ? ` · mis à jour à ${hm(t.updated_at)}` : ''}</p>
      </div>
      {!t ? <Spinner /> : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat tone="green" value={`${t.present} / ${t.expected}`} label="présents" />
            <Stat tone="blue" value={F(t.collected)} label="encaissé" />
            <Stat tone="orange" value={F(t.spent)} label="dépensé" />
          </div>
          <Link to="/patron/equipe/surveiller" className={cn('flex items-center gap-3 rounded-xl px-4 py-3.5 font-semibold no-underline', t.watch_today ? 'bg-[#FEE4E2] text-[#912018]' : 'bg-[#F2F4F7] text-[#344054]')}>
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span className="flex-1">{t.watch_today ? `${t.watch_today} point${t.watch_today > 1 ? 's' : ''} à surveiller aujourd'hui` : 'Rien à surveiller pour le moment'}</span>
            <ChevronRight className="h-4 w-4" />
          </Link>
          <div className="grid grid-cols-3 gap-2">
            <Link to="/patron/equipe/journal" className="rounded-xl border border-[#E4E7EC] bg-white py-2.5 text-center text-xs font-semibold text-[#101828] no-underline">Journal</Link>
            <Link to="/patron/depenses" className="rounded-xl border border-[#E4E7EC] bg-white py-2.5 text-center text-xs font-semibold text-[#101828] no-underline">Dépenses</Link>
            <Link to="/patron/depenses/par-employe" className="rounded-xl border border-[#E4E7EC] bg-white py-2.5 text-center text-xs font-semibold text-[#101828] no-underline">Par employé</Link>
          </div>
          <Chips<Range> value={range} onChange={setRange} options={RANGES} />
          {t.rows.length === 0 && <Card className="items-center py-8 text-center text-sm text-[#5B6472]">Aucun employé avec un accès à l'application.</Card>}
          {t.rows.map((r) => (
            <Link key={r.user_id} to={`/patron/equipe/${r.user_id}`} className="no-underline">
              <Card className="gap-2 text-[#101828]">
                <div className="flex items-center gap-3">
                  <Avatar name={r.name} />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[17px] font-bold">{r.name}</p>
                    <p className="m-0 truncate text-sm text-[#5B6472]">{r.position || 'Employé'}</p>
                  </div>
                  <PresencePill p={r.presence} />
                </div>
                {(r.sales || r.collected || r.spent) ? (
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-[#5B6472]">
                    <span>{r.sales} vente{r.sales > 1 ? 's' : ''} · encaissé <b className="text-[#101828]">{F(r.collected)}</b></span>
                    {r.spent > 0 && <span>dépenses <b className="text-[#C2410C]">{F(r.spent)}</b></span>}
                  </div>
                ) : <p className="m-0 text-sm text-[#5B6472]">{r.presence.state === 'absent' ? 'Absence non justifiée' : 'Rien enregistré sur la période'}</p>}
              </Card>
            </Link>
          ))}
        </>
      )}
    </div>
  );
}

// ─── S2 · Activité d'un employé ─────────────────────────────────────────────
export function PatronEmployeActivite() {
  const { uid = '' } = useParams();
  const nav = useNavigate();
  const [range, setRange] = useState<Range>('day');
  const [a, setA] = useState<EmployeeActivity | null>(null);
  useEffect(() => {
    sGet<EmployeeActivity>(`/employee/${uid}?range=${range}`).then(setA).catch((e) => { toast.error(errMsg(e)); nav('/patron/equipe', { replace: true }); });
  }, [uid, range, nav]);
  const monthName = new Date().toLocaleDateString('fr-FR', { month: 'long' }).replace(/^./, (c) => c.toUpperCase());

  const share = async () => {
    if (!a) return;
    const text = `${a.name} · ${RANGES.find((r) => r[0] === range)?.[1]}\n${a.sales} vente(s), encaissé ${F(a.collected)}, dépensé ${F(a.spent)}\n`
      + a.items.slice(0, 20).map((i) => `${hm(i.at)} ${i.title}${i.body ? ` : ${i.body}` : ''}`).join('\n');
    try {
      if (navigator.share) await navigator.share({ title: `Activité de ${a.name}`, text });
      else { await navigator.clipboard.writeText(text); toast.success('Résumé copié'); }
    } catch { /* partage annulé */ }
  };

  return (
    <div className="flex flex-col gap-3">
      <TopBar title="Activité" back="/patron/equipe" right={<button aria-label="Partager" onClick={share} className="flex h-10 w-10 items-center justify-center"><Share2 className="h-5 w-5" /></button>} />
      {!a ? <Spinner /> : (
        <>
          <Card className="flex-row items-center gap-3">
            <Avatar name={a.name} className="h-14 w-14 text-lg" />
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-xl font-bold">{a.name}</p>
              <p className="m-0 truncate text-sm text-[#5B6472]">{a.position || 'Employé'}{a.presence.clock_in ? ` · arrivée ${hm(a.presence.clock_in)}` : ''}</p>
            </div>
            {a.phone && (
              <div className="flex gap-2">
                <a href={`tel:${a.phone}`} aria-label="Appeler" className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E7EC] text-[#101828]"><Phone className="h-5 w-5" /></a>
                <a href={waLink(a.phone)} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E7EC] text-[#15803D]"><MessageCircle className="h-5 w-5" /></a>
              </div>
            )}
          </Card>
          <Chips<Range> value={range} onChange={setRange} options={[['day', "Aujourd'hui"], ['week', 'Semaine'], ['month', monthName]]} />
          <div className="grid grid-cols-3 gap-2">
            <Stat tone="blue" value={a.sales} label={`vente${a.sales > 1 ? 's' : ''}`} />
            <Stat tone="green" value={F(a.collected)} label="encaissé" />
            <Stat tone="orange" value={F(a.spent)} label="dépensé" />
            <Stat tone="violet" value={a.products} label={`produit${a.products > 1 ? 's' : ''} créé${a.products > 1 ? 's' : ''}`} />
            <Stat tone="teal" value={a.inventories} label={`inventaire${a.inventories > 1 ? 's' : ''}`} />
            <Stat tone="gray" value={a.requests} label={`demande${a.requests > 1 ? 's' : ''}`} />
          </div>
          <Card className="gap-0">
            <div className="flex items-center justify-between border-b border-[#E4E7EC] pb-2">
              <p className="m-0 text-[17px] font-bold">Ce qui a été fait</p>
              <Link to={`/patron/equipe/journal?q=${encodeURIComponent(a.first_name)}`} className="text-sm font-semibold text-[#0B57D0] no-underline">Tout le journal</Link>
            </div>
            {a.items.length ? <Feed items={a.items} groupByDay={range !== 'day'} /> : <p className="m-0 py-6 text-center text-sm text-[#5B6472]">Rien d'enregistré sur cette période.</p>}
          </Card>
          <div className="grid grid-cols-2 gap-2">
            <Link to={`/patron/depenses?user=${a.user_id}`} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#0B57D0] text-sm font-semibold text-[#0B57D0] no-underline"><Receipt className="h-4 w-4" />Ses dépenses</Link>
            <Link to={`/patron/equipe/${a.user_id}/caisse`} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#0B57D0] text-sm font-semibold text-[#0B57D0] no-underline"><Banknote className="h-4 w-4" />Sa caisse</Link>
          </div>
        </>
      )}
    </div>
  );
}
