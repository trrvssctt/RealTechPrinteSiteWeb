import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Camera, Loader2, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Pill } from '@/components/immo/ImmoUi';
import { errMsg } from '@/lib/immo';
import { achatsUpload, type CatalogProduct } from '@/lib/achats';
import { cn } from '@/lib/utils';

// Photo prise ou choisie (bon de livraison, reçu, facture), envoyée tout de suite
export function PhotoField({ label, url, setUrl }: { label: string; url: string; setUrl: (u: string) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className={cn('flex cursor-pointer items-center gap-3 rounded-lg border p-3', !url && 'border-dashed border-blue-300 bg-blue-50/50')}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-gray-100">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : url ? <img src={url} alt="" className="h-10 w-10 rounded object-cover" /> : <Camera className="h-4 w-4 text-blue-600" />}
      </span>
      <span className="flex-1 text-sm">
        <span className="block font-medium text-gray-900">{label}</span>
        <span className={url ? 'text-xs text-emerald-700' : 'text-xs text-gray-500'}>{url ? 'Photo ajoutée' : 'Facultatif · JPG ou PNG, 5 Mo au plus'}</span>
      </span>
      {url && <span className="text-sm font-medium text-blue-700">Refaire</span>}
      <input type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        setBusy(true);
        try { setUrl(await achatsUpload(f)); } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); e.target.value = ''; }
      }} />
    </label>
  );
}

// Choix d'un produit du catalogue (déjà achetés chez ce fournisseur en premier)
export function ProductPicker({ open, onClose, catalog, known, onPick }: {
  open: boolean; onClose: () => void; catalog: CatalogProduct[]; known: string[]; onPick: (p: CatalogProduct) => void;
}) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const rows = catalog.filter((p) => !s || p.name.toLowerCase().includes(s) || p.sku?.toLowerCase().includes(s));
    // Produits déjà achetés chez ce fournisseur en premier
    return rows.sort((a, b) => Number(known.includes(b.id)) - Number(known.includes(a.id))).slice(0, 60);
  }, [catalog, q, known]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Ajouter un produit</DialogTitle></DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <Input autoFocus className="pl-9" placeholder="Nom ou référence" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="max-h-[50vh] divide-y overflow-y-auto rounded-lg border">
          {list.map((p) => (
            <button key={p.id} type="button" onClick={() => { onPick(p); }}
              className={cn('flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-blue-50')}>
              <span>
                <span className="font-medium text-gray-900">{p.name}</span>
                {known.includes(p.id) && <Pill tone="blue" className="ml-2">déjà acheté ici</Pill>}
              </span>
              <span className="whitespace-nowrap text-xs text-gray-500">stock {p.stock ?? '—'}</span>
            </button>
          ))}
          {!list.length && <p className="p-4 text-center text-sm text-gray-500">Aucun produit. Utilisez « Article hors catalogue ».</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
