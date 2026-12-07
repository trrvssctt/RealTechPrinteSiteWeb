import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Search, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { errMsg, fcfa, dateFr } from '@/lib/immo';
import { CONTRACT_TYPES, PAY_METHODS, TODAY_STATUS, daysBetween, hhmm, rhGet, todayDakar, type Employee } from '@/lib/rh';
import { Avatar, CompanySwitch, CompanyTag, Empty, NativeSelect, RhHeader, StatusPill, companyQuery, useCompany } from '@/components/rh/RhUi';
import EmployeeDialog from '@/components/rh/EmployeeDialog';

export default function RhEmployes() {
  const [company, setCompany] = useCompany();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [list, setList] = useState<Employee[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(params.get('nouveau') === '1');

  const load = useCallback(() => {
    const qs = new URLSearchParams();
    if (company) qs.set('company', company);
    if (status) qs.set('status', status);
    rhGet<Employee[]>(`/employees?${qs}`).then(setList).catch((e) => toast.error(errMsg(e)));
  }, [company, status]);
  useEffect(load, [load]);

  const s = q.trim().toLowerCase();
  const shown = (list || []).filter((e) => !s || `${e.first_name} ${e.last_name} ${e.phone} ${e.matricule} ${e.position || ''} ${e.department || ''}`.toLowerCase().includes(s));
  const today = todayDakar();

  return (
    <div>
      <RhHeader
        title="Employés"
        subtitle={list ? `${list.length} fiche(s)${companyQuery(company) ? '' : ' · deux sociétés'}` : undefined}
        actions={
          <>
            <CompanySwitch value={company} onChange={setCompany} />
            <Button onClick={() => setCreating(true)}><UserPlus className="mr-2 h-4 w-4" />Nouvel employé</Button>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input className="pl-9" placeholder="Nom, téléphone, matricule, poste…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <NativeSelect className="sm:w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">En poste</option>
          <option value="ACTIF">Actifs</option>
          <option value="SUSPENDU">Suspendus</option>
          <option value="SORTI">Sortis</option>
        </NativeSelect>
      </div>

      {!list ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : shown.length === 0 ? (
        <Empty title="Aucun employé" text="Ajoutez vos employés pour suivre leurs contrats, leur pointage et leur paie." action={<Button onClick={() => setCreating(true)}>Ajouter un employé</Button>} />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Employé</th>
                <th className="px-4 py-3">Poste</th>
                <th className="px-4 py-3">Contrat</th>
                <th className="px-4 py-3 text-right">Salaire de base</th>
                <th className="px-4 py-3">Aujourd'hui</th>
                <th className="px-4 py-3">Paiement</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {shown.map((e) => {
                const left = e.contract_end ? daysBetween(today, e.contract_end) : null;
                return (
                  <tr key={e.id} className="cursor-pointer hover:bg-gray-50" onClick={() => navigate(`/admin/rh/employes/${e.id}`)}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={`${e.first_name} ${e.last_name}`} className="from-blue-500 to-indigo-600" />
                        <div>
                          <Link to={`/admin/rh/employes/${e.id}`} className="font-medium text-gray-900 hover:underline" onClick={(x) => x.stopPropagation()}>{e.first_name} {e.last_name}</Link>
                          <p className="flex items-center gap-1.5 text-xs text-gray-500">{!company && <CompanyTag company={e.company} />}{e.matricule} · {e.phone}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-gray-900">{e.position || '—'}</p>
                      <p className="text-xs text-gray-500">{e.department || ''}</p>
                    </td>
                    <td className="px-4 py-3">
                      {e.contract_type ? (
                        <>
                          <p className="font-medium">{CONTRACT_TYPES[e.contract_type]}{e.contract_status === 'SUSPENDU' && <span className="ml-1 text-amber-700">(suspendu)</span>}</p>
                          {e.contract_end && <p className={`text-xs ${left != null && left <= 30 ? 'font-semibold text-red-600' : 'text-gray-500'}`}>fin le {dateFr(e.contract_end)}</p>}
                        </>
                      ) : <span className="text-xs font-medium text-red-600">Sans contrat</span>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{e.base_salary ? fcfa(e.base_salary) : '—'}</td>
                    <td className="px-4 py-3">
                      {e.today_status && <StatusPill map={TODAY_STATUS} value={e.today_status} />}
                      {e.clock_in && <p className="mt-0.5 text-xs text-gray-500">{hhmm(e.clock_in)}{e.clock_out ? ` → ${hhmm(e.clock_out)}` : ''}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">
                      {PAY_METHODS[e.pay_method]}
                      {!e.has_portal && <p className="text-amber-700">Espace employé non activé</p>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <EmployeeDialog
        open={creating}
        onOpenChange={(o) => { setCreating(o); if (!o && params.get('nouveau')) { params.delete('nouveau'); setParams(params, { replace: true }); } }}
        defaultCompany={company}
        onSaved={(e) => navigate(`/admin/rh/employes/${e.id}?contrat=1`)}
      />
    </div>
  );
}
