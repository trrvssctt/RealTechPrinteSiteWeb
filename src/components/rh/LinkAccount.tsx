import { useState } from 'react';
import { Check, Loader2, UserPlus, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { dateFr, errMsg } from '@/lib/immo';
import { rhGet, rhSend } from '@/lib/rh';

export type LinkableUser = { id: string; full_name: string | null; email: string; last_login_at: string | null; orders: number };

/**
 * « Activer son espace » : si des comptes employés existent déjà sans fiche
 * (ex. ceux de l'admin web), on demande d'abord si la personne en a un.
 * Le rattacher garde ses ventes et encaissements sous un seul compte.
 */
export function useActivatePortal(employeeId: string, sendCode: () => Promise<void>, reload: () => void) {
  const [users, setUsers] = useState<LinkableUser[] | null>(null);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      // Si la liste ne se charge pas, on s'arrête : créer un compte en aveugle
      // couperait l'historique d'un employé qui en a déjà un
      const list = await rhGet<LinkableUser[]>('/linkable-users');
      if (list.length) setUsers(list);
      else await sendCode();
    } catch (e) {
      toast.error(`Impossible de vérifier les comptes existants : ${errMsg(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const pick = async (userId: string | null) => {
    setBusy(true);
    try {
      if (userId) {
        await rhSend('POST', `/employees/${employeeId}/link-user`, { user_id: userId });
        toast.success('Compte rattaché');
        reload();
      }
      setUsers(null);
      await sendCode();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const dialog = users ? <LinkAccountDialog users={users} busy={busy} onPick={pick} onClose={() => setUsers(null)} /> : null;
  return { start, busy, dialog };
}

function LinkAccountDialog({ users, busy, onPick, onClose }: { users: LinkableUser[]; busy: boolean; onPick: (id: string | null) => void; onClose: () => void }) {
  const [sel, setSel] = useState<string | null>(null);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 text-[#101828]" onClick={(e) => e.stopPropagation()}>
        <h2 className="m-0 text-lg font-bold">Compte déjà existant ?</h2>
        <p className="m-0 mt-1 text-sm text-[#5B6472]">
          Si la personne utilisait déjà l'administration, choisissez son compte : ses ventes et encaissements restent à son nom.
          Le code envoyé remplace son ancien mot de passe.
        </p>
        <div className="mt-4 flex flex-col gap-2">
          {users.map((u) => (
            <button key={u.id} type="button" onClick={() => setSel(u.id)}
              className={cn('flex items-center gap-3 rounded-xl border p-3 text-left', sel === u.id ? 'border-[#0B57D0] bg-[#EAF1FE]' : 'border-[#E4E7EC] bg-white')}>
              <UserRound className="h-5 w-5 shrink-0 text-[#5B6472]" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{u.full_name || u.email}</span>
                <span className="block text-xs text-[#5B6472]">
                  {u.orders} vente(s){u.last_login_at ? ` · dernière connexion ${dateFr(u.last_login_at)}` : ' · aucune connexion'}
                </span>
              </span>
              {sel === u.id && <Check className="h-5 w-5 text-[#0B57D0]" />}
            </button>
          ))}
          <button type="button" onClick={() => setSel('new')}
            className={cn('flex items-center gap-3 rounded-xl border p-3 text-left', sel === 'new' ? 'border-[#0B57D0] bg-[#EAF1FE]' : 'border-[#E4E7EC] bg-white')}>
            <UserPlus className="h-5 w-5 shrink-0 text-[#5B6472]" />
            <span className="flex-1 font-semibold">Non, créer un nouveau compte</span>
            {sel === 'new' && <Check className="h-5 w-5 text-[#0B57D0]" />}
          </button>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} className="h-11 rounded-xl border border-[#E4E7EC] font-semibold">Annuler</button>
          <button type="button" disabled={!sel || busy} onClick={() => onPick(sel === 'new' ? null : sel)}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#0B57D0] font-semibold text-white disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Activer
          </button>
        </div>
      </div>
    </div>
  );
}
