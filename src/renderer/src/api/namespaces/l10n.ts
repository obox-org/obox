import { translate } from '../../core/i18n';
import type { LocaleCode } from '../../core/types';
import type { OboxL10nAPI } from '../types';

export function createScopedL10n(
  getLocale: () => LocaleCode,
  bundles?: Partial<Record<LocaleCode, Record<string, string>>>,
): OboxL10nAPI {
  return {
    get locale() {
      return getLocale();
    },
    get bundle() {
      const loc = getLocale();
      if (!bundles) return undefined;
      return { ...(bundles['en-US'] ?? {}), ...(bundles[loc] ?? {}) };
    },
    t(
      messageOrOptions: string | { message: string; args?: Record<string, string | number | boolean> },
      ...positionalArgs: Array<string | number | boolean>
    ): string {
      const loc = getLocale();
      const rawKey = typeof messageOrOptions === 'string' ? messageOrOptions : messageOrOptions.message;
      const mergedBundle = bundles ? { ...(bundles['en-US'] ?? {}), ...(bundles[loc] ?? {}) } : undefined;
      let text = mergedBundle?.[rawKey] ?? translate(loc, rawKey);

      if (typeof messageOrOptions === 'object' && messageOrOptions.args) {
        for (const [k, v] of Object.entries(messageOrOptions.args)) {
          text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
        }
      } else if (positionalArgs.length > 0) {
        positionalArgs.forEach((arg, idx) => {
          text = text.replace(new RegExp(`\\{${idx}\\}`, 'g'), String(arg));
        });
      }
      return text;
    },
  };
}
