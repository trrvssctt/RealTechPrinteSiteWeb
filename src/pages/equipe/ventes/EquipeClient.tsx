// E15 · Fiche client, et feuille « Nouveau client / Modifier »
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loader2, MessageCircle, Phone, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { errMsg } from '@/lib/immo';
import { F, aSend, fmtPhone, telLink, waLink, wGet, type ClientDetail } from '@/lib/equipe';
import { ETopBar } from '../EquipeLayout';
import { BottomBar, ClientAvatar, Empty, OrderCardView, Sheet, btnPrimary } from './ui';

export interface SavedClient { id: string; full_name: string; phone: string | null }

export default function EquipeClient() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const [c, setC] = useState<ClientDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const load = useCallback(() => { wGet<ClientDetail>(`/clients/${id}`).then(setC).catch((e) => toast.error(errMsg(e))); }, [id]);
  useEffect(load, [load]);

  return (
    <div className="pb-24">
      <ETopBar title="Client" right={c && <button onClick={() => setEditing(true)} className="px-2 text-[15px] font-semibold text-[#0B57D0]">Modifier</button>} />
      {!c ? <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div> : (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl border border-[#E4E7EC] bg-white p-4">
            <div className="flex items-center gap-3">
              <ClientAvatar name={c.full_name} className="h-14 w-14 text-base" />
              <div className="min-w-0">
                <p className="m-0 truncate text-xl font-bold">{c.full_name}</p>
                <p className="m-0 text-sm text-[#5B6472]">{[fmtPhone(c.phone), c.address].filter(Boolean).join(' · ') || 'Pas de téléphone'}</p>
              </div>
            </div>
            {c.phone && (
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <a href={telLink(c.phone)} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#0B57D0] font-semibold text-[#0B57D0] no-underline"><Phone className="h-5 w-5" />Appeler</a>
                <a href={waLink(c.phone)} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#15803D] font-semibold text-white no-underline"><MessageCircle className="h-5 w-5" />WhatsApp</a>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-[#E4E7EC] bg-white p-3.5">
              <p className="m-0 text-[13px] text-[#5B6472]">Total acheté · {c.orders} cmd</p>
              <p className="m-0 text-xl font-bold">{F(c.spent)}</p>
            </div>
            <div className={c.due > 0 ? 'rounded-2xl border border-[#FED7AA] bg-[#FFF4E8] p-3.5' : 'rounded-2xl border border-[#E4E7EC] bg-white p-3.5'}>
              <p className={c.due > 0 ? 'm-0 text-[13px] text-[#C2410C]' : 'm-0 text-[13px] text-[#5B6472]'}>{c.due > 0 ? 'Il doit encore' : 'Reste dû'}</p>
              <p className={c.due > 0 ? 'm-0 text-xl font-bold text-[#9A3412]' : 'm-0 text-xl font-bold text-[#15803D]'}>{c.due > 0 ? F(c.due) : 'Rien'}</p>
            </div>
          </div>
          <h2 className="m-0 mt-1 text-[17px] font-bold">Ses commandes</h2>
          {c.recent.length === 0 ? <Empty>Pas encore de commande.</Empty> : c.recent.map((o) => <OrderCardView key={o.id} o={o} showClient={false} />)}
        </div>
      )}
      {c && (
        <BottomBar>
          <button className={btnPrimary} onClick={() => nav(`/equipe/ventes/nouvelle?client=${c.id}`)}><ShoppingCart className="h-5 w-5" />Nouvelle vente pour ce client</button>
        </BottomBar>
      )}
      {c && <ClientSheet open={editing} client={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} />}
    </div>
  );
}

/** Créer (nom + téléphone suffisent) ou modifier un client. */
export function ClientSheet({ open, onClose, onSaved, client, initialName }: {
  open: boolean; onClose: () => void; onSaved: (c: SavedClient) => void;
  client?: { id: string; full_name: string; phone: string | null; address: string | null }; initialName?: string;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(client?.full_name || initialName || '');
    setPhone(client?.phone || '');
    setAddress(client?.address || '');
  }, [open, client, initialName]);

  const save = async () => {
    const digits = phone.replace(/\D/g, '');
    if (name.trim().length < 2) return toast.error('Indiquez le nom du client');
    if (digits.length < 9) return toast.error('Indiquez un numéro de téléphone (9 chiffres)');
    setBusy(true);
    try {
      const body = { full_name: name.trim(), phone: phone.trim(), address: address.trim() };
      const saved = client
        ? await aSend<SavedClient>('PUT', `/clients/${client.id}`, body)
        : await aSend<SavedClient>('POST', '/clients', { ...body, created_by_channel: 'manual' });
      toast.success(client ? 'Client modifié' : 'Client ajouté');
      onSaved({ id: saved.id || client!.id, full_name: body.full_name, phone: body.phone });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={client ? 'Modifier le client' : 'Nouveau client'} subtitle={client ? undefined : 'Le nom et le téléphone suffisent'}>
      <div className="flex flex-col gap-3 pb-2">
        <Field label="Nom *"><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className={inputCls} placeholder="Ex. Teranga Sport" /></Field>
        <Field label="Téléphone *">
          <div className="flex overflow-hidden rounded-xl border border-[#D0D5DD] bg-white">
            <span className="flex items-center bg-[#F2F4F7] px-3 text-[15px] font-semibold text-[#344054]">+221</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className="min-w-0 flex-1 px-3 py-3 text-[16px] outline-none" placeholder="77 000 00 00" />
          </div>
        </Field>
        <Field label="Adresse (facultatif)"><input value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} placeholder="Quartier, ville" /></Field>
        <button className={btnPrimary} disabled={busy} onClick={save}>{busy && <Loader2 className="h-5 w-5 animate-spin" />}{client ? 'Enregistrer' : 'Ajouter le client'}</button>
      </div>
    </Sheet>
  );
}

export const inputCls = 'w-full rounded-xl border border-[#D0D5DD] bg-white px-3 py-3 text-[16px] outline-none focus:border-[#0B57D0]';
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1.5"><span className="text-sm font-semibold text-[#344054]">{label}</span>{children}</label>;
}

export function ClientLink({ id, children }: { id: string | null; children: React.ReactNode }) {
  return id ? <Link to={`/equipe/ventes/client/${id}`} className="text-inherit no-underline">{children}</Link> : <>{children}</>;
}
