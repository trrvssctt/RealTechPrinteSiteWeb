import { Download, ShieldCheck, Smartphone } from 'lucide-react';
import { apkSize, useAppInfo } from './admin/AccesReserve';
import logoRealtech from '../../assets/logo_realtech.png';

// ─────────────────────────────────────────────────────────────────────────────
// /application : page publique ouverte par le QR code ou le lien WhatsApp.
// Télécharger l'APK des employés et l'installer, en trois étapes.
// ─────────────────────────────────────────────────────────────────────────────
export default function AppDownload() {
  const info = useAppInfo();
  const steps = [
    'Touchez « Télécharger », puis ouvrez le fichier RealTech.apk.',
    'Si Android le demande, autorisez l\'installation depuis le navigateur (Paramètres › Autoriser cette source).',
    'Ouvrez RealTech et connectez-vous avec votre numéro et votre code habituel.',
  ];
  return (
    <div className="flex min-h-screen flex-col items-center bg-[#F4F6FA] px-5 py-10 text-[#101828]">
      <img src={logoRealtech} alt="RealTech" className="h-14 object-contain" />
      <div className="mt-8 w-full max-w-md rounded-3xl border border-[#E4E7EC] bg-white p-6">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#EAF1FE] text-[#0B57D0]"><Smartphone className="h-7 w-7" /></span>
        <h1 className="m-0 mt-4 text-2xl font-bold">L'application RealTech</h1>
        <p className="m-0 mt-2 text-[#475467]">Pour les employés : ventes, encaissements, stock, dépenses, pointage, congés et bulletins.</p>
        {info?.available ? (
          <a href={info.apk_url} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B57D0] px-5 py-4 text-base font-semibold text-white">
            <Download className="h-5 w-5" /> Télécharger {info.size ? <span className="whitespace-nowrap font-normal opacity-80">· {apkSize(info.size)}</span> : null}
          </a>
        ) : (
          <p className="mt-6 rounded-xl bg-[#F2F4F7] px-4 py-3 text-sm text-[#5B6472]">
            {info ? "Le téléchargement arrive bientôt : demandez l'application au gestionnaire." : 'Chargement…'}
          </p>
        )}
        <p className="m-0 mt-2 text-center text-sm text-[#5B6472]">Android {info?.min_android || 8} ou plus récent</p>
        <ol className="mt-6 space-y-3 p-0">
          {steps.map((s, i) => (
            <li key={i} className="flex list-none gap-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#EAF1FE] text-sm font-bold text-[#0B57D0]">{i + 1}</span>
              <span className="text-[15px] leading-snug">{s}</span>
            </li>
          ))}
        </ol>
        <p className="m-0 mt-6 flex items-center gap-2 text-sm text-[#5B6472]"><ShieldCheck className="h-4 w-4 text-[#15803D]" /> Application officielle de RealTech, fournie par le gestionnaire.</p>
      </div>
    </div>
  );
}
