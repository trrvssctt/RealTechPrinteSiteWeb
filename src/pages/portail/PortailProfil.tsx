import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { KeyRound, Loader2, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateFr, errMsg } from '@/lib/immo';
import { PAY_METHODS } from '@/lib/rh';
import { pSend } from '@/lib/portail';
import { Field } from '@/components/rh/RhUi';
import { PCard, PLogout, PTitle, initials, usePortal } from './PortailLayout';

export default function PortailProfil() {
  const { me, reload } = usePortal();
  const [f, setF] = useState({ email: '', address: '', emergency_name: '', emergency_phone: '' });
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState({ current: '', next: '', confirm: '' });
  const [codeBusy, setCodeBusy] = useState(false);

  useEffect(() => {
    setF({ email: me.email || '', address: me.address || '', emergency_name: me.emergency_name || '', emergency_phone: me.emergency_phone || '' });
  }, [me]);

  const save = async () => {
    setBusy(true);
    try { await pSend('PATCH', '/profile', f); toast.success('Coordonnées enregistrées'); reload(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const changeCode = async () => {
    setCodeBusy(true);
    try {
      await pSend('POST', '/code', { current: code.current, next: code.next });
      toast.success('Code modifié. Vos autres appareils sont déconnectés.');
      setCode({ current: '', next: '', confirm: '' });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setCodeBusy(false);
    }
  };
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

  return (
    <div>
      <PTitle icon={User} title="Mon profil" subtitle="Vos informations personnelles et votre sécurité" />
      <PCard className="mb-5 flex items-center gap-4">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-100 text-xl font-bold text-blue-700">{initials(me)}</div>
        <div>
          <p className="text-lg font-bold">{me.first_name} {me.last_name}</p>
          <p className="text-sm text-gray-500">{[me.position, me.department].filter(Boolean).join(' · ')}</p>
          <p className="text-xs text-gray-500">Matricule {me.matricule} · {me.company_name}</p>
        </div>
      </PCard>

      <div className="grid gap-5 lg:grid-cols-2">
        <PCard>
          <h2 className="mb-4 font-semibold">Coordonnées</h2>
          <div className="space-y-4">
            <Field label="Téléphone (WhatsApp)" hint="Pour le changer, contactez l'administration"><Input value={me.phone} disabled /></Field>
            <Field label="E-mail"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Adresse"><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
            <Field label="Paiement du salaire" hint="Modifiable par l'administration"><Input value={`${PAY_METHODS[me.pay_method]}${me.pay_account ? ` · ${me.pay_account}` : ''}`} disabled /></Field>
            <Field label="Contact d'urgence"><Input value={f.emergency_name} onChange={(e) => setF({ ...f, emergency_name: e.target.value })} /></Field>
            <Field label="Téléphone du contact"><Input inputMode="tel" value={f.emergency_phone} onChange={(e) => setF({ ...f, emergency_phone: e.target.value })} /></Field>
          </div>
          <Button className="mt-4" onClick={save} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer</Button>
        </PCard>

        <div className="space-y-5">
          <PCard>
            <h2 className="mb-1 flex items-center gap-2 font-semibold"><KeyRound className="h-4 w-4" />Code personnel</h2>
            <p className="mb-4 text-xs text-gray-500">Membre depuis le {dateFr(me.hire_date)}. Choisissez 6 chiffres faciles à retenir pour vous seul.</p>
            <div className="space-y-3">
              <Field label="Code actuel"><Input type="password" inputMode="numeric" value={code.current} onChange={(e) => setCode({ ...code, current: digits(e.target.value) })} /></Field>
              <Field label="Nouveau code (6 chiffres)"><Input type="password" inputMode="numeric" value={code.next} onChange={(e) => setCode({ ...code, next: digits(e.target.value) })} /></Field>
              <Field label="Confirmer le nouveau code"><Input type="password" inputMode="numeric" value={code.confirm} onChange={(e) => setCode({ ...code, confirm: digits(e.target.value) })} /></Field>
            </div>
            {code.confirm && code.confirm !== code.next && <p className="mt-2 text-sm text-red-700">Les deux codes ne correspondent pas.</p>}
            <Button className="mt-4" variant="outline" disabled={codeBusy || code.current.length < 4 || code.next.length !== 6 || code.next !== code.confirm} onClick={changeCode}>
              {codeBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Changer mon code
            </Button>
          </PCard>
          <div className="lg:hidden"><PLogout /></div>
        </div>
      </div>
    </div>
  );
}
