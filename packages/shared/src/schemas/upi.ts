import { z } from 'zod';
import { CURRENCY, VPA_REGEX } from '../constants/limits.js';

export const VpaSchema = z
  .string()
  .trim()
  .min(3, 'VPA is too short')
  .max(128, 'VPA is too long')
  .regex(VPA_REGEX, 'Invalid UPI VPA format. Must be format: handle@bank (e.g., ramesh@okaxis)');

export interface BuildUpiDeepLinkOptions {
  vpa: string;
  payeeName: string;
  amountInr: number;
  transactionNote?: string;
}

/**
 * Normalizes payee names and transaction notes for strict NPCI/PSP UPI URI parsing.
 * Removes characters known to cause intent rejection in BHIM and strict bank PSP apps.
 */
function sanitizeUpiText(value: string, maxLength: number): string {
  return value
    .replace(/[^A-Za-z0-9 .,-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .trim();
}

/**
 * Builds an NPCI-compliant UPI deep link for Android, iOS, and UPI QR codes.
 * Format: upi://pay?pa=<VPA>&pn=<name>&am=<amount>&cu=INR&tn=<note>
 * Uses strict RFC 3986 percent-encoding (%20 spaces) and preserves literal '@' in VPA
 * so strict parsers like BHIM and OS native app choosers parse parameters reliably.
 */
export function buildUpiDeepLink(options: BuildUpiDeepLinkOptions): string {
  const { vpa, payeeName, amountInr, transactionNote } = options;

  // Validate VPA format before constructing URI
  const normalizedVpa = VpaSchema.parse(vpa);

  if (!Number.isFinite(amountInr) || amountInr <= 0) {
    throw new Error('Tip amount must be greater than zero.');
  }

  const safePayeeName = sanitizeUpiText(payeeName, 64) || 'Waitstaff';
  const safeAmount = Number.isInteger(amountInr) ? String(amountInr) : amountInr.toFixed(2);
  // Preserves '@' verbatim inside validated VPA while encoding unexpected characters cleanly
  const encodedPa = encodeURIComponent(normalizedVpa).replace(/%40/g, '@');

  const queryParts = [
    `pa=${encodedPa}`,
    `pn=${encodeURIComponent(safePayeeName)}`,
    `am=${safeAmount}`,
    `cu=${CURRENCY}`,
  ];

  if (transactionNote && transactionNote.trim().length > 0) {
    const safeNote = sanitizeUpiText(transactionNote, 50);
    if (safeNote.length > 0) {
      queryParts.push(`tn=${encodeURIComponent(safeNote)}`);
    }
  }

  return `upi://pay?${queryParts.join('&')}`;
}

/**
 * Parses a raw scanned UPI QR code string to extract the VPA and Payee Name.
 */
export function parseUpiQrString(rawQr: string): { vpa: string; payeeName?: string } | null {
  try {
    if (!rawQr.startsWith('upi://pay')) {
      return null;
    }
    const url = new URL(rawQr);
    const pa = url.searchParams.get('pa');
    if (!pa || !VPA_REGEX.test(pa)) {
      return null;
    }
    const pn = url.searchParams.get('pn');
    if (pn && pn.trim().length > 0) {
      return { vpa: pa.trim(), payeeName: pn.trim() };
    }
    return { vpa: pa.trim() };
  } catch {
    return null;
  }
}
