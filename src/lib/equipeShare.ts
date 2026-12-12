// Partage d'une facture / proforma sur WhatsApp depuis l'application des employés.
// Android (application) : feuille de partage du téléphone (WhatsApp, e-mail…).
// Navigateur mobile : partage natif avec le PDF si possible ; sinon le PDF est
// téléchargé et WhatsApp s'ouvre sur la conversation du client avec un message.
import { aSend, waLink } from '@/lib/equipe';
import { invoicePdfBlob } from '@/lib/invoicePdf';
import { isNativeApp, openPdfBlob } from '@/lib/native';
import { fmtAmount, type Invoice } from '@/lib/invoiceTemplate';

export const fetchInvoiceFull = (id: string) => aSend<Invoice>('GET', `/invoices/${id}`);

export function invoiceMessage(inv: Invoice) {
  const kind = inv.invoice_type === 'proforma' ? 'proforma' : 'facture';
  return `Bonjour ${inv.client?.name || ''}, voici votre ${kind} ${inv.invoice_number} de RealTech Print : ${fmtAmount(Number(inv.total_amount)).replace(/[\u202f\u00a0]/g, ' ')} FCFA. Merci de votre confiance.`.replace(/\s+,/, ',');
}

/** 'shared' : partagé avec le PDF ; 'downloaded' : PDF téléchargé + WhatsApp ouvert. */
export async function shareInvoice(inv: Invoice): Promise<'shared' | 'downloaded'> {
  const blob = await invoicePdfBlob(inv);
  const name = `${inv.invoice_type === 'proforma' ? 'Proforma' : 'Facture'}-${inv.invoice_number}.pdf`;
  if (isNativeApp()) {
    await openPdfBlob(blob, name);
    return 'shared';
  }
  const file = new File([blob], name, { type: 'application/pdf' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text: invoiceMessage(inv) });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  downloadBlob(blob, name);
  if (inv.client?.phone) window.open(waLink(inv.client.phone, invoiceMessage(inv)), '_blank', 'noopener');
  return 'downloaded';
}

export async function downloadInvoice(inv: Invoice) {
  const blob = await invoicePdfBlob(inv);
  const name = `${inv.invoice_type === 'proforma' ? 'Proforma' : 'Facture'}-${inv.invoice_number}.pdf`;
  if (isNativeApp()) return openPdfBlob(blob, name);
  downloadBlob(blob, name);
}

/** Enregistre un fichier : feuille de partage dans l'application, téléchargement sinon. */
export async function saveBlob(blob: Blob, name: string) {
  if (isNativeApp()) return openPdfBlob(blob, name);
  downloadBlob(blob, name);
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Facture d'une vente : créée à la première demande, puis toujours la même. */
export async function invoiceForOrder(orderId: string): Promise<Invoice> {
  const inv = await aSend<Invoice>('POST', '/invoices/from-order', { order_id: orderId });
  return fetchInvoiceFull(inv.id);
}
