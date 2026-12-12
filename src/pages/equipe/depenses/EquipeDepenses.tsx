// E25 · Mes dépenses : toutes, en attente, validées, refusées (motif du patron visible)
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { F, tileOfCategorie, wGet, type MyExpense } from '@/lib/equipe';
import { ETopBar } from '../EquipeLayout';
import { Empty } from '../ventes/ui';
import { Spinner } from '../ventes/EquipeVentes';
import { placedLabel } from '../ventes/ui';
import { ExpenseStatus, TileIcon } from './tiles';

type Tab = 'all' | 'pending' | 'valid' | 'rejected';
type Data = { rows: MyExpense[]; month: { n: number; total: number }; pending: number };

export default function EquipeDepenses() {
  const [tab, setTab] = useState<Tab>('all');
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    setData(null);
    wGet<Data>(`/expenses?status=${tab}`).then(setData).catch((e) => { toast.error(errMsg(e)); setData({ rows: [], month: { n: 0, total: 0 }, pending: 0 }); });
  }, [tab]);
  const month = new Date().toLocaleDateString('fr-FR', { month: 'long' });

  return (
    <div className="flex flex-col gap-3">
      <ETopBar title="Mes dépenses" back="/equipe/moi"
        right={<Link to="/equipe/depenses/nouvelle" aria-label="Nouvelle dépense" className="flex h-10 w-10 items-center justify-center text-[#101828]"><Plus className="h-6 w-6" /></Link>} />
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
        {([['all', 'Toutes'], ['pending', `En attente${data?.pending ? ` ${data.pending}` : ''}`], ['valid', 'Validées'], ['rejected', 'Refusées']] as [Tab, string][]).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)}
            className={cn('shrink-0 rounded-full border px-4 py-2 text-[15px] font-semibold', tab === id ? 'border-[#0B57D0] bg-[#0B57D0] text-white' : 'border-[#E4E7EC] bg-white text-[#344054]')}>{label}</button>
        ))}
      </div>
      {data && (
        <div className="flex items-center justify-between rounded-2xl border border-[#E4E7EC] bg-white px-4 py-3.5">
          <span className="text-[15px] text-[#5B6472] first-letter:uppercase">{month} · {data.month.n} dépense{data.month.n > 1 ? 's' : ''}</span>
          <span className="text-[17px] font-bold">{F(data.month.total)}</span>
        </div>
      )}
      {!data ? <Spinner /> : data.rows.length === 0 ? <Empty>Aucune dépense ici.</Empty> : data.rows.map((d) => {
        const how = d.paid_with === 'perso' ? `mon argent${d.statut === 'valide' ? (d.reimbursed_at ? ' · remboursé' : ' · à rembourser') : ''}` : 'caisse';
        return (
          <div key={d.id} className="flex items-start gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3.5">
            <TileIcon tile={tileOfCategorie(d.categorie)} />
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[16px] font-bold leading-snug">{d.description}</p>
              <p className="m-0 text-[13px] text-[#5B6472]">
                {d.statut === 'rejete' && d.commentaire_admin
                  ? <>{placedLabel(d.created_at)} · motif : « {d.commentaire_admin} »{d.retenue ? ' · retenu sur salaire' : ''}</>
                  : <>{placedLabel(d.created_at)} · {how}{!d.receipt_url ? ' · sans reçu' : ''}</>}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <span className="text-[16px] font-bold">{F(d.amount)}</span>
              <ExpenseStatus statut={d.statut} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
