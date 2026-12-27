import type { CategoryId, Product, SiteConfig } from '../schemas/catalog';
import { CATEGORY_META } from '../schemas/catalog';

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export interface CartOrderItem {
  product: Pick<Product, 'id' | 'name' | 'category' | 'price'>;
  size: string;
  quantity: number;
}

export interface CustomerDetails {
  name: string;
  address: string;
  note?: string;
}

export function sanitizeText(input: string, maxLen: number): string {
  return String(input ?? '')
    .replace(CONTROL_CHARS_RE, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLen);
}

export function formatMoney(amount: number, currencySymbol = 'Rs'): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `${sanitizeText(currencySymbol, 8)} ${safeAmount.toLocaleString('en-US')}`;
}

export function normalizeWhatsAppNumber(phone: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!/^\d{8,15}$/.test(digits)) {
    throw new Error(`Invalid WhatsApp phone number: "${phone}"`);
  }
  return digits;
}

export function buildWhatsAppUrl(phone: string, message?: string): string {
  const normalized = normalizeWhatsAppNumber(phone);
  const base = `https://wa.me/${normalized}`;
  if (!message || !message.trim()) return base;
  const trimmed = sanitizeText(message, 2500);
  return `${base}?text=${encodeURIComponent(trimmed)}`;
}

function categoryLabel(category: CategoryId): string {
  return CATEGORY_META[category]?.label ?? category;
}

export function buildQuickOrderMessage(
  site: Pick<SiteConfig, 'brandName' | 'brandHighlight' | 'currencySymbol' | 'offer'>,
  product: Pick<Product, 'id' | 'name' | 'category' | 'price'>,
  size: string
): string {
  const brand = `${site.brandName} ${site.brandHighlight}`.trim();
  const safeSize = sanitizeText(size, 16) || 'M';
  const lines = [
    `Hi ${brand}! I'd like to order:`,
    '',
    `• ${sanitizeText(product.name, 100)}`,
    `  Category: ${categoryLabel(product.category)} | SKU: ${product.id}`,
    `  Size: ${safeSize} | Qty: 1`,
    `  Price: ${formatMoney(product.price, site.currencySymbol)}`,
  ];

  if (site.offer?.enabled && site.offer.whatsappPackageLine) {
    lines.push('', sanitizeText(site.offer.whatsappPackageLine, 220));
  }

  lines.push('', 'Please confirm availability and delivery details. Thanks!');
  return lines.join('\n');
}

export function buildCartOrderMessage(
  site: Pick<SiteConfig, 'brandName' | 'brandHighlight' | 'currencySymbol' | 'offer'>,
  items: CartOrderItem[],
  customer: CustomerDetails
): string {
  const brand = `${site.brandName} ${site.brandHighlight}`.trim();
  const safeItems = items.filter((item) => item.quantity > 0);
  let total = 0;

  const lines = [`Hi ${brand}! New sportswear order:`, ''];

  safeItems.forEach((item, index) => {
    const qty = Math.min(20, Math.max(1, Math.floor(item.quantity)));
    const lineTotal = qty * item.product.price;
    total += lineTotal;
    lines.push(
      `${index + 1}. ${sanitizeText(item.product.name, 100)} (${categoryLabel(item.product.category)})`
    );
    lines.push(
      `   SKU: ${item.product.id} | Size: ${sanitizeText(item.size, 16)} | Qty: ${qty} × ${formatMoney(item.product.price, site.currencySymbol)} = ${formatMoney(lineTotal, site.currencySymbol)}`
    );
  });

  lines.push('', `Total: ${formatMoney(total, site.currencySymbol)}`);

  if (site.offer?.enabled && site.offer.whatsappPackageLine) {
    lines.push(sanitizeText(site.offer.whatsappPackageLine, 220));
  }

  lines.push(
    '',
    `Name: ${sanitizeText(customer.name, 80)}`,
    `Delivery Address: ${sanitizeText(customer.address, 250)}`
  );

  const safeNote = sanitizeText(customer.note ?? '', 200);
  if (safeNote) {
    lines.push(`Note / Color Preference: ${safeNote}`);
  }

  lines.push('', 'Please confirm my order and delivery timing. Thanks!');
  return lines.join('\n');
}
