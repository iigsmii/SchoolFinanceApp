import { Capacitor, registerPlugin } from '@capacitor/core';

/** Bank Saderat's read-only statement site. */
export const BANK_STATEMENT_URL = 'https://billing.bsi.ir/';

interface BankBrowserPlugin {
  open(options: { url: string }): Promise<{ cancelled: boolean; name?: string; base64?: string }>;
}
const BankBrowser = registerPlugin<BankBrowserPlugin>('BankBrowser');

/** False on the web and on APKs built before the plugin existed. */
export const canFetchFromBank = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('BankBrowser');

/** Opens the site and resolves with the Excel file the user exports there, or null if they closed it. */
export async function fetchBankStatement(): Promise<ArrayBuffer | null> {
  const res = await BankBrowser.open({ url: BANK_STATEMENT_URL });
  if (res.cancelled || !res.base64) return null;
  const raw = atob(res.base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}
