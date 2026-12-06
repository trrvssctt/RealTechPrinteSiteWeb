import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Send } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { immoGet, immoSend, errMsg } from '@/lib/immo';

// Relance d'un impayé : message prérempli, modifiable, envoyé sur WhatsApp
export default function RelanceDialog({ installmentId, tenantName, open, onOpenChange, onDone }: {
  installmentId: string | null; tenantName?: string; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void;
}) {
  const [message, setMessage] = useState('');
  const [phone, setPhone] = useState('');
  const [attach, setAttach] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !installmentId) return;
    setMessage(''); setAttach(true);
    immoGet<{ message: string; phone: string }>(`/installments/${installmentId}/reminder-preview`)
      .then((r) => { setMessage(r.message); setPhone(r.phone); })
      .catch((e) => toast.error(errMsg(e)));
  }, [open, installmentId]);

  const send = async () => {
    setBusy(true);
    try {
      await immoSend('POST', `/installments/${installmentId}/remind`, { message, attach_invoice: attach });
      toast.success('Relance envoyée sur WhatsApp');
      onOpenChange(false);
      onDone?.();
    } catch (e: unknown) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Relancer {tenantName}</DialogTitle>
          <DialogDescription>Message WhatsApp envoyé au {phone || '…'}. Vous pouvez le modifier.</DialogDescription>
        </DialogHeader>
        <Textarea rows={7} value={message} onChange={(e) => setMessage(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <Checkbox checked={attach} onCheckedChange={(v) => setAttach(!!v)} /> Joindre la facture en PDF
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={send} disabled={busy || !message.trim()}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Envoyer la relance
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
