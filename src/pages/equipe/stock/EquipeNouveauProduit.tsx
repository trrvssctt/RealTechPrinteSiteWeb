// E18 · Photos · E19 · Informations · E20 · Produit créé
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Camera, CheckCircle2, Globe, Image as ImageIcon, Info, Link2, Loader2, Smartphone, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errMsg } from '@/lib/immo';
import { F, uploadProductPhoto, wGet, wSend, type Category } from '@/lib/equipe';
import { ETopBar } from '../EquipeLayout';
import { BottomBar, Segmented, btnOutline, btnPrimary } from '../ventes/ui';
import { Field, inputCls } from '../ventes/EquipeClient';
import { CountInput, ProductThumb, ScanButton } from './ui';

type Similar = { id: string; name: string; sku: string | null; price: number; stock: number; image_url: string | null };
type Created = { id: string; name: string; sku: string | null; price: number; stock: number; image_url: string | null; is_active: boolean };
const EMPTY = { name: '', category_id: '', sku: '', short_description: '', description: '', price: '', tva: '18' as '18' | '0', stock: 0, threshold: 5, is_active: true, featured: false };

export default function EquipeNouveauProduit() {
  const [step, setStep] = useState<'photos' | 'infos' | 'done'>('photos');
  const [photos, setPhotos] = useState<string[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [created, setCreated] = useState<Created | null>(null);
  const restart = () => { setPhotos([]); setForm(EMPTY); setCreated(null); setStep('photos'); };

  if (step === 'done' && created) return <Done p={created} onAgain={restart} />;
  if (step === 'infos') return <Infos photos={photos} form={form} setForm={setForm} onBack={() => setStep('photos')} onCreated={(p) => { setCreated(p); setStep('done'); }} />;
  return <Photos photos={photos} setPhotos={setPhotos} onNext={() => setStep('infos')} />;
}

// ─── E18 · Photos ───────────────────────────────────────────────────────────
function Photos({ photos, setPhotos, onNext }: { photos: string[]; setPhotos: (fn: (p: string[]) => string[]) => void; onNext: () => void }) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [link, setLink] = useState('');
  const [linkState, setLinkState] = useState<'idle' | 'checking' | 'bad'>('idle');

  const upload = async (files: FileList | null) => {
    const list = Array.from(files || []).slice(0, 8 - photos.length);
    if (!list.length) return;
    setBusy((n) => n + list.length);
    for (const f of list) {
      try {
        const url = await uploadProductPhoto(f);
        setPhotos((p) => [...p, url]);
      } catch (e) { toast.error(errMsg(e)); } finally { setBusy((n) => n - 1); }
    }
  };
  // Lien : on vérifie que l'image s'affiche avant de l'ajouter
  const addLink = () => {
    const url = link.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) return setLinkState('bad');
    setLinkState('checking');
    const img = new Image();
    img.onload = () => { setPhotos((p) => [...p, url]); setLink(''); setLinkState('idle'); };
    img.onerror = () => setLinkState('bad');
    img.src = url;
  };
  const main = (i: number) => setPhotos((p) => [p[i], ...p.filter((_, j) => j !== i)]);
  const remove = (i: number) => setPhotos((p) => p.filter((_, j) => j !== i));

  return (
    <div className="flex flex-col gap-3 pb-28">
      <ETopBar title="Nouveau produit" subtitle="Étape 1 sur 2 · Photos" back="/equipe/stock" />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
      <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />

      {photos.length === 0 && !busy ? (
        <button onClick={() => camera.current?.click()} className="flex aspect-[4/3] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[#B2CCFF] bg-[#F5F8FF] text-[#0B57D0]">
          <Camera className="h-12 w-12" />
          <span className="text-[17px] font-semibold">Prendre une photo</span>
          <span className="text-[13px] text-[#5B6472]">Sur fond clair, produit bien centré</span>
        </button>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {photos.map((u, i) => (
            <div key={u + i} className={cn('relative aspect-square overflow-hidden rounded-xl border-2 bg-white', i === 0 ? 'border-[#0B57D0]' : 'border-[#E4E7EC]')}>
              <img src={u} alt="" className="h-full w-full object-cover" />
              <button aria-label="Retirer" onClick={() => remove(i)} className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white"><X className="h-4 w-4" /></button>
              <button aria-label="Photo principale" onClick={() => main(i)} className={cn('absolute bottom-1 left-1 flex h-7 items-center gap-1 rounded-full px-2 text-xs font-semibold', i === 0 ? 'bg-[#0B57D0] text-white' : 'bg-white/90 text-[#344054]')}>
                <Star className={cn('h-3.5 w-3.5', i === 0 && 'fill-current')} />{i === 0 ? 'Principale' : ''}
              </button>
            </div>
          ))}
          {Array.from({ length: busy }).map((_, i) => (
            <div key={`b${i}`} className="flex aspect-square items-center justify-center rounded-xl border border-[#E4E7EC] bg-[#F9FAFB]"><Loader2 className="h-6 w-6 animate-spin text-[#98A2B3]" /></div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button className={cn(btnOutline, 'h-12 min-h-12 text-[15px]')} onClick={() => camera.current?.click()} disabled={photos.length >= 8}><Camera className="h-5 w-5" />Appareil photo</button>
        <button className={cn(btnOutline, 'h-12 min-h-12 text-[15px]')} onClick={() => gallery.current?.click()} disabled={photos.length >= 8}><ImageIcon className="h-5 w-5" />Galerie</button>
      </div>

      <Field label="Ou coller le lien d'une image">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Link2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98A2B3]" />
            <input value={link} onChange={(e) => { setLink(e.target.value); setLinkState('idle'); }} inputMode="url" placeholder="https://…" className={cn(inputCls, 'pl-9', linkState === 'bad' && 'border-[#F04438]')} />
          </div>
          <button onClick={addLink} disabled={!link.trim() || linkState === 'checking'} className="rounded-xl bg-[#101828] px-4 text-[15px] font-semibold text-white disabled:opacity-40">
            {linkState === 'checking' ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Ajouter'}
          </button>
        </div>
      </Field>
      {linkState === 'bad' && <p className="-mt-2 m-0 text-[13px] text-[#B42318]">Ce lien n'affiche pas d'image. Copiez l'adresse de l'image elle-même.</p>}
      {photos.length > 0 && <p className="m-0 text-[13px] text-[#5B6472]">La photo marquée d'une étoile est la photo principale, sur l'appli et le site.</p>}

      <BottomBar>
        {photos.length === 0 && <button className={btnOutline} onClick={onNext} disabled={busy > 0}>Passer</button>}
        <button className={btnPrimary} onClick={onNext} disabled={busy > 0 || photos.length === 0}>Continuer</button>
      </BottomBar>
    </div>
  );
}

// ─── E19 · Informations ─────────────────────────────────────────────────────
function Infos({ photos, form, setForm, onBack, onCreated }: {
  photos: string[]; form: typeof EMPTY; setForm: (fn: (f: typeof EMPTY) => typeof EMPTY) => void; onBack: () => void; onCreated: (p: Created) => void;
}) {
  const [cats, setCats] = useState<Category[]>([]);
  const [similar, setSimilar] = useState<Similar[]>([]);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setForm((f) => ({ ...f, [k]: v }));
  useEffect(() => { wGet<Category[]>('/categories').then(setCats).catch(() => {}); }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      wGet<Similar[]>(`/products/similar?name=${encodeURIComponent(form.name)}&sku=${encodeURIComponent(form.sku)}`).then(setSimilar).catch(() => setSimilar([]));
    }, 400);
    return () => clearTimeout(t);
  }, [form.name, form.sku]);

  const price = Number(form.price) || 0;
  const ht = Math.round(price / (1 + Number(form.tva) / 100));
  const ok = form.name.trim().length >= 2 && form.category_id && price > 0;
  const save = async () => {
    setBusy(true);
    try {
      const p = await wSend<Omit<Created, 'is_active'>>('/products', {
        name: form.name.trim(), category_id: Number(form.category_id), sku: form.sku.trim(), short_description: form.short_description.trim(),
        description: form.description.trim(), price, tva_rate: Number(form.tva), stock: form.stock, threshold: form.threshold,
        is_active: form.is_active, featured: form.featured, images: photos,
      });
      onCreated({ ...p, is_active: form.is_active });
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  const section = 'flex flex-col gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3.5';
  return (
    <div className="flex flex-col gap-3 pb-28">
      <ETopBar title="Nouveau produit" subtitle="Étape 2 sur 2 · Informations" />
      <button onClick={onBack} className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3 text-left">
        <ProductThumb name={form.name || 'Produit'} url={photos[0] || null} />
        <span className="flex-1 text-[14px] text-[#5B6472]">{photos.length ? `${photos.length} photo(s)` : 'Sans photo'}</span>
        <span className="text-sm font-semibold text-[#0B57D0]">Modifier</span>
      </button>

      <div className={section}>
        <p className="m-0 text-[15px] font-bold">Général</p>
        <Field label="Nom du produit *"><input value={form.name} onChange={(e) => set('name', e.target.value)} className={inputCls} placeholder="Ex. Encre DTF blanche 1 L" /></Field>
        <Field label="Catégorie *">
          <select value={form.category_id} onChange={(e) => set('category_id', e.target.value)} className={inputCls}>
            <option value="">Choisir</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Référence (SKU)">
          <div className="flex gap-2">
            <input value={form.sku} onChange={(e) => set('sku', e.target.value)} className={inputCls} placeholder="Facultatif" />
            <ScanButton onCode={(c) => set('sku', c)} className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-xl border border-[#D0D5DD] bg-white" />
          </div>
        </Field>
        {similar.length > 0 && (
          <div className="rounded-xl border border-[#FEDF89] bg-[#FFFAEB] p-3">
            <p className="m-0 flex items-center gap-2 text-[14px] font-semibold text-[#93370D]"><AlertTriangle className="h-4 w-4" />Ce produit existe peut-être déjà</p>
            {similar.map((s) => (
              <Link key={s.id} to={`/equipe/stock/produit/${s.id}`} className="mt-2 flex items-center gap-2.5 text-[#101828] no-underline">
                <ProductThumb name={s.name} url={s.image_url} className="h-10 w-10" />
                <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-semibold">{s.name}</span><span className="text-xs text-[#5B6472]">{[s.sku, F(s.price), `stock ${s.stock}`].filter(Boolean).join(' · ')}</span></span>
              </Link>
            ))}
          </div>
        )}
        <Field label="Description courte"><input value={form.short_description} onChange={(e) => set('short_description', e.target.value)} className={inputCls} placeholder="Une ligne, affichée sur le site" /></Field>
        <Field label="Description détaillée"><textarea value={form.description} onChange={(e) => set('description', e.target.value)} rows={3} className={inputCls} /></Field>
      </div>

      <div className={section}>
        <p className="m-0 text-[15px] font-bold">Prix et stock</p>
        <Field label="Prix de vente TTC (F CFA) *"><input value={form.price} onChange={(e) => set('price', e.target.value.replace(/\D/g, ''))} inputMode="numeric" className={inputCls} placeholder="0" /></Field>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold text-[#344054]">TVA</span>
          <Segmented<'18' | '0'> value={form.tva} onChange={(v) => set('tva', v)} options={[{ id: '18', label: '18 %' }, { id: '0', label: '0 %' }]} className="w-40" />
        </div>
        {price > 0 && <p className="-mt-1 m-0 text-[13px] text-[#5B6472]">Prix hors taxe : {F(ht)}</p>}
        <div className="flex items-center justify-between gap-3">
          <span><span className="block text-sm font-semibold text-[#344054]">Stock compté</span><span className="text-xs text-[#5B6472]">Ce que vous avez sous les yeux</span></span>
          <CountInput value={form.stock} onChange={(n) => set('stock', n ?? 0)} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span><span className="block text-sm font-semibold text-[#344054]">Seuil d'alerte</span><span className="text-xs text-[#5B6472]">Alerte quand il en reste autant</span></span>
          <CountInput value={form.threshold} onChange={(n) => set('threshold', n ?? 0)} />
        </div>
        <p className="m-0 flex gap-2 rounded-xl bg-[#F2F4F7] p-3 text-[13px] text-[#344054]"><Info className="h-4 w-4 shrink-0" />Pas de prix d'achat ici : le patron le renseigne lui-même.</p>
      </div>

      <div className={section}>
        <Toggle label="Afficher sur le site" hint="Visible dans la boutique en ligne" on={form.is_active} onChange={(v) => set('is_active', v)} />
        <Toggle label="Produit vedette" hint="Mis en avant sur la page d'accueil" on={form.featured} onChange={(v) => set('featured', v)} />
      </div>

      <BottomBar>
        <button className={btnPrimary} disabled={!ok || busy} onClick={save}>{busy && <Loader2 className="h-5 w-5 animate-spin" />}Créer le produit</button>
      </BottomBar>
    </div>
  );
}

function Toggle({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex items-center gap-3 text-left">
      <span className="flex-1"><span className="block text-[15px] font-semibold">{label}</span><span className="text-xs text-[#5B6472]">{hint}</span></span>
      <span className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors', on ? 'bg-[#0B57D0]' : 'bg-[#D0D5DD]')}>
        <span className={cn('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
      </span>
    </button>
  );
}

// ─── E20 · Produit créé ─────────────────────────────────────────────────────
function Done({ p, onAgain }: { p: Created; onAgain: () => void }) {
  const nav = useNavigate();
  return (
    <div className="flex flex-col gap-3 pb-6 pt-[calc(env(safe-area-inset-top)+28px)]">
      <div className="flex flex-col items-center gap-2 text-center">
        <CheckCircle2 className="h-16 w-16 text-[#15803D]" />
        <h1 className="m-0 text-[22px] font-bold">Produit créé</h1>
        <p className="m-0 text-[15px] text-[#5B6472]">{p.name} est disponible à la vente.</p>
      </div>
      <div className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3.5">
        <Smartphone className="h-5 w-5 shrink-0 text-[#0B57D0]" />
        <ProductThumb name={p.name} url={p.image_url} className="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <p className="m-0 truncate font-bold">{p.name}</p>
          <p className="m-0 text-[13px] text-[#5B6472]">{[p.sku, F(p.price), `stock ${p.stock}`].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      <div className="flex items-center gap-3 rounded-2xl border border-[#E4E7EC] bg-white p-3.5">
        <Globe className={cn('h-5 w-5 shrink-0', p.is_active ? 'text-[#15803D]' : 'text-[#98A2B3]')} />
        <p className="m-0 text-[14px]">{p.is_active ? 'Visible sur le site dans quelques instants' : "Masqué sur le site : le patron pourra l'afficher"}</p>
      </div>
      <p className="m-0 flex items-center gap-2 text-[13px] text-[#5B6472]"><Info className="h-4 w-4 shrink-0" />Pour corriger une information, demandez au patron.</p>
      <button className={btnPrimary} onClick={onAgain}>Créer un autre produit</button>
      <button className={btnOutline} onClick={() => nav(`/equipe/stock/produit/${p.id}`, { replace: true })}>Voir le produit</button>
    </div>
  );
}
