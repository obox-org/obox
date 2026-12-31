/**
 * obox Ant Design-Inspired Standard HTML Web Components (`<obox-*>`)
 *
 * Single source of truth used in TWO places:
 *  1. Main Electron / Web renderer (`src/renderer/src/main.tsx` calls `installOboxWebComponents()`)
 *     so all 4 core system extensions (`apps`, `extensions`, `settings`, `web`) use `<obox-*>` natively.
 *  2. All sandboxed HTML & Vite extension micro-frontends via `injectOboxShim()`
 *     (`src/shared/sandboxShim.ts` -> `internalBridge.ts`, `webServer.ts`, `sandboxRpc.ts`).
 *
 * All 54 components use Shadow DOM + `--wb-*` semantic theme tokens + `--wb-font-family`
 * + `--wb-font-size`, inherit Dark / Light / Liquid Glass themes with zero imports,
 * and enforce `outline: none !important` across every interactive control.
 */

import { installOboxWebComponents } from './oboxWebComponentsCore';

export { installOboxWebComponents };

export const OBOX_WEB_COMPONENT_TAGS = [
  // General
  'obox-button',
  'obox-typography',
  'obox-divider',
  // Layout
  'obox-space',
  'obox-flex',
  'obox-row',
  'obox-col',
  // Navigation
  'obox-tabs',
  'obox-tab',
  'obox-breadcrumb',
  'obox-breadcrumb-item',
  'obox-dropdown',
  'obox-menu',
  'obox-menu-item',
  'obox-pagination',
  'obox-steps',
  'obox-step',
  // Data Entry
  'obox-input',
  'obox-textarea',
  'obox-input-number',
  'obox-select',
  'obox-checkbox',
  'obox-radio-group',
  'obox-radio',
  'obox-switch',
  'obox-slider',
  'obox-rate',
  'obox-segmented',
  'obox-form-item',
  // Data Display
  'obox-card',
  'obox-badge',
  'obox-tag',
  'obox-avatar',
  'obox-collapse',
  'obox-collapse-panel',
  'obox-descriptions',
  'obox-descriptions-item',
  'obox-empty',
  'obox-list',
  'obox-list-item',
  'obox-popover',
  'obox-statistic',
  'obox-table',
  'obox-timeline',
  'obox-timeline-item',
  'obox-tooltip',
  // Feedback
  'obox-alert',
  'obox-drawer',
  'obox-modal',
  'obox-popconfirm',
  'obox-progress',
  'obox-result',
  'obox-skeleton',
  'obox-spin',
] as const;

export const SANDBOX_OBOX_BASE_STYLE = `<style id="obox-base-ui">
*,
*::before,
*::after,
button,
input,
select,
textarea,
a,
[role="button"],
[role="tab"],
[role="menuitem"],
[role="option"],
[tabindex],
*:focus,
*:focus-visible,
button:focus,
button:focus-visible,
input:focus,
input:focus-visible,
select:focus,
select:focus-visible,
textarea:focus,
textarea:focus-visible {
  outline: none !important;
}
html, body {
  font-family: var(--wb-font-family, 'HarmonyOS Sans', system-ui, -apple-system, BlinkMacSystemFont, sans-serif);
}
</style>`;

const SERIALIZED_INSTALLER = installOboxWebComponents
  .toString()
  .replace(/<\/script/gi, '<\\/script');

export const OBOX_WEB_COMPONENTS_SCRIPT = `<script id="obox-web-components">(function(){var __name=function(t){return t};(${SERIALIZED_INSTALLER})();})();</script>`;

export const OBOX_WEB_COMPONENTS_BUNDLE = `${SANDBOX_OBOX_BASE_STYLE}${OBOX_WEB_COMPONENTS_SCRIPT}`;
