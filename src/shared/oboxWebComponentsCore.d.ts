import type { DetailedHTMLProps, HTMLAttributes, ReactNode } from 'react';

export function installOboxWebComponents(): void;

export type OboxCustomEvent<T = Record<string, unknown>> = CustomEvent<T>;

export interface OboxSelectOptionItem {
  value: string;
  label: string;
  disabled?: boolean;
  fontFamily?: string;
}

export interface OboxDropdownItem {
  key: string;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  divider?: boolean;
}

export interface OboxTableColumn {
  key: string;
  title: string;
  dataIndex?: string;
  width?: string | number;
  align?: 'left' | 'center' | 'right';
}

export interface OboxMessageApi {
  info(content: string, duration?: number): void;
  success(content: string, duration?: number): void;
  warning(content: string, duration?: number): void;
  error(content: string, duration?: number): void;
  loading(content: string, duration?: number): void;
}

export interface OboxUIWindowApi {
  version: string;
  tags: string[];
  message: OboxMessageApi;
}

declare global {
  interface Window {
    __oboxWebComponentsLoaded?: boolean;
    oboxUI?: OboxUIWindowApi;
  }
}

type OboxBaseProps<T extends HTMLElement = HTMLElement> = DetailedHTMLProps<
  HTMLAttributes<T>,
  T
> & {
  children?: ReactNode;
  slot?: string;
  class?: string;
  'onobox-change'?: (e: OboxCustomEvent<any>) => void;
  'onobox-input'?: (e: OboxCustomEvent<any>) => void;
  'onobox-close'?: (e: OboxCustomEvent<any>) => void;
  'onobox-select'?: (e: OboxCustomEvent<any>) => void;
  'onobox-ok'?: (e: OboxCustomEvent<any>) => void;
  'onobox-cancel'?: (e: OboxCustomEvent<any>) => void;
  'onobox-confirm'?: (e: OboxCustomEvent<any>) => void;
  'onobox-clear'?: (e: OboxCustomEvent<any>) => void;
  'onobox-copy'?: (e: OboxCustomEvent<any>) => void;
  'onobox-row-click'?: (e: OboxCustomEvent<any>) => void;
};

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      // Category 1: General
      'obox-button': OboxBaseProps & {
        variant?: 'primary' | 'secondary' | 'dashed' | 'text' | 'link' | 'ghost' | 'danger';
        size?: 'xs' | 'sm' | 'md' | 'lg';
        shape?: 'default' | 'round' | 'circle';
        type?: 'button' | 'submit' | 'reset';
        disabled?: boolean;
        loading?: boolean;
        block?: boolean;
        danger?: boolean;
      };
      'obox-typography': OboxBaseProps & {
        variant?: 'h1' | 'h2' | 'h3' | 'h4' | 'body' | 'secondary' | 'muted' | 'code';
        tone?: 'default' | 'secondary' | 'muted' | 'accent' | 'success' | 'warning' | 'danger';
        strong?: boolean;
        italic?: boolean;
        underline?: boolean;
        delete?: boolean;
        code?: boolean;
        copyable?: boolean;
        ellipsis?: boolean;
      };
      'obox-divider': OboxBaseProps & {
        orientation?: 'horizontal' | 'vertical';
        align?: 'left' | 'center' | 'right';
        dashed?: boolean;
        plain?: boolean;
        label?: string;
      };

      // Category 2: Layout
      'obox-space': OboxBaseProps & {
        direction?: 'horizontal' | 'vertical';
        size?: 'xs' | 'sm' | 'md' | 'lg' | string | number;
        align?: 'start' | 'end' | 'center' | 'baseline' | 'stretch';
        wrap?: boolean;
      };
      'obox-flex': OboxBaseProps & {
        vertical?: boolean;
        wrap?: boolean | string;
        justify?: string;
        align?: string;
        gap?: string | number;
      };
      'obox-row': OboxBaseProps & {
        gutter?: string | number;
        align?: string;
        justify?: string;
        wrap?: boolean;
      };
      'obox-col': OboxBaseProps & {
        span?: number | string;
        offset?: number | string;
      };

      // Category 3: Navigation
      'obox-tabs': OboxBaseProps & {
        value?: string;
        variant?: 'segmented' | 'line' | 'card';
        size?: 'sm' | 'md';
        block?: boolean;
      };
      'obox-tab': OboxBaseProps & {
        value?: string;
        active?: boolean;
        disabled?: boolean;
      };
      'obox-breadcrumb': OboxBaseProps & {
        separator?: string;
      };
      'obox-breadcrumb-item': OboxBaseProps & {
        href?: string;
        current?: boolean;
      };
      'obox-dropdown': OboxBaseProps & {
        trigger?: 'click' | 'hover';
        placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end';
        disabled?: boolean;
        items?: OboxDropdownItem[];
      };
      'obox-menu': OboxBaseProps & {
        mode?: 'vertical' | 'horizontal';
        value?: string;
      };
      'obox-menu-item': OboxBaseProps & {
        value?: string;
        active?: boolean;
        disabled?: boolean;
        danger?: boolean;
      };
      'obox-pagination': OboxBaseProps & {
        current?: number | string;
        total?: number | string;
        'page-size'?: number | string;
        disabled?: boolean;
        simple?: boolean;
      };
      'obox-steps': OboxBaseProps & {
        current?: number | string;
        direction?: 'horizontal' | 'vertical';
        status?: 'process' | 'wait' | 'finish' | 'error';
      };
      'obox-step': OboxBaseProps & {
        title?: string;
        description?: string;
        status?: 'process' | 'wait' | 'finish' | 'error';
      };

      // Category 4: Data Entry
      'obox-input': OboxBaseProps & {
        type?: string;
        value?: string;
        placeholder?: string;
        label?: string;
        hint?: string;
        error?: string;
        disabled?: boolean;
        readonly?: boolean;
        name?: string;
        size?: 'sm' | 'md' | 'lg';
        'allow-clear'?: boolean;
        mono?: boolean;
        maxlength?: number | string;
        autocomplete?: string;
      };
      'obox-textarea': OboxBaseProps & {
        value?: string;
        placeholder?: string;
        label?: string;
        hint?: string;
        error?: string;
        disabled?: boolean;
        readonly?: boolean;
        rows?: number | string;
        'show-count'?: boolean;
        maxlength?: number | string;
        mono?: boolean;
      };
      'obox-input-number': OboxBaseProps & {
        value?: number | string;
        min?: number | string;
        max?: number | string;
        step?: number | string;
        label?: string;
        hint?: string;
        error?: string;
        placeholder?: string;
        disabled?: boolean;
        readonly?: boolean;
        size?: 'sm' | 'md' | 'lg';
      };
      'obox-select': OboxBaseProps & {
        value?: string;
        placeholder?: string;
        label?: string;
        disabled?: boolean;
        searchable?: boolean;
        'search-placeholder'?: string;
        'empty-text'?: string;
        size?: 'sm' | 'md' | 'lg';
        'allow-clear'?: boolean;
        options?: OboxSelectOptionItem[];
      };
      'obox-checkbox': OboxBaseProps & {
        checked?: boolean;
        indeterminate?: boolean;
        disabled?: boolean;
        label?: string;
      };
      'obox-radio-group': OboxBaseProps & {
        value?: string;
        direction?: 'horizontal' | 'vertical';
        disabled?: boolean;
      };
      'obox-radio': OboxBaseProps & {
        value?: string;
        checked?: boolean;
        disabled?: boolean;
        label?: string;
      };
      'obox-switch': OboxBaseProps & {
        checked?: boolean;
        disabled?: boolean;
        label?: string;
        description?: string;
        size?: 'sm' | 'md';
      };
      'obox-slider': OboxBaseProps & {
        value?: number | string;
        min?: number | string;
        max?: number | string;
        step?: number | string;
        disabled?: boolean;
        'show-value'?: boolean;
      };
      'obox-rate': OboxBaseProps & {
        value?: number | string;
        count?: number | string;
        disabled?: boolean;
        readonly?: boolean;
      };
      'obox-segmented': OboxBaseProps & {
        value?: string;
        size?: 'sm' | 'md';
        block?: boolean;
        disabled?: boolean;
        options?: Array<string | { value: string; label: string; disabled?: boolean }>;
      };
      'obox-form-item': OboxBaseProps & {
        label?: string;
        required?: boolean;
        hint?: string;
        error?: string;
        layout?: 'vertical' | 'horizontal';
      };

      // Category 5: Data Display
      'obox-card': OboxBaseProps & {
        title?: string;
        subtitle?: string;
        padding?: 'none' | 'sm' | 'md' | 'lg';
        hoverable?: boolean;
        bordered?: boolean | 'true' | 'false';
      };
      'obox-badge': OboxBaseProps & {
        tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
        count?: number | string;
        dot?: boolean;
        'overflow-count'?: number | string;
        status?: 'default' | 'success' | 'processing' | 'warning' | 'error';
        text?: string;
      };
      'obox-tag': OboxBaseProps & {
        tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
        closable?: boolean;
        bordered?: boolean | 'true' | 'false';
      };
      'obox-avatar': OboxBaseProps & {
        src?: string;
        alt?: string;
        text?: string;
        size?: 'xs' | 'sm' | 'md' | 'lg' | number | string;
        shape?: 'circle' | 'square';
      };
      'obox-collapse': OboxBaseProps & {
        accordion?: boolean;
        bordered?: boolean | 'true' | 'false';
      };
      'obox-collapse-panel': OboxBaseProps & {
        header?: string;
        open?: boolean;
        disabled?: boolean;
      };
      'obox-descriptions': OboxBaseProps & {
        title?: string;
        columns?: number | string;
        bordered?: boolean;
        size?: 'sm' | 'md';
      };
      'obox-descriptions-item': OboxBaseProps & {
        label?: string;
        span?: number | string;
        mono?: boolean;
      };
      'obox-empty': OboxBaseProps & {
        title?: string;
        description?: string;
      };
      'obox-list': OboxBaseProps & {
        bordered?: boolean;
        size?: 'sm' | 'md';
      };
      'obox-list-item': OboxBaseProps & {
        title?: string;
        description?: string;
      };
      'obox-popover': OboxBaseProps & {
        title?: string;
        trigger?: 'click' | 'hover';
        placement?: 'top' | 'bottom' | 'left' | 'right';
        open?: boolean;
      };
      'obox-statistic': OboxBaseProps & {
        title?: string;
        value?: string | number;
        prefix?: string;
        suffix?: string;
        tone?: 'default' | 'accent' | 'success' | 'warning' | 'danger';
      };
      'obox-table': OboxBaseProps & {
        size?: 'sm' | 'md';
        bordered?: boolean;
        striped?: boolean;
        'empty-text'?: string;
        columns?: OboxTableColumn[];
        dataSource?: Array<Record<string, unknown>>;
      };
      'obox-timeline': OboxBaseProps;
      'obox-timeline-item': OboxBaseProps & {
        label?: string;
        tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
      };
      'obox-tooltip': OboxBaseProps & {
        content?: string;
        placement?: 'top' | 'bottom' | 'left' | 'right';
      };

      // Category 6: Feedback
      'obox-alert': OboxBaseProps & {
        tone?: 'info' | 'success' | 'warning' | 'error';
        title?: string;
        closable?: boolean;
      };
      'obox-drawer': OboxBaseProps & {
        open?: boolean;
        title?: string;
        placement?: 'right' | 'left' | 'top' | 'bottom';
        width?: number | string;
        closable?: boolean | 'true' | 'false';
        'mask-closable'?: boolean | 'true' | 'false';
      };
      'obox-modal': OboxBaseProps & {
        open?: boolean;
        title?: string;
        width?: number | string;
        closable?: boolean | 'true' | 'false';
        'mask-closable'?: boolean | 'true' | 'false';
        'ok-text'?: string;
        'cancel-text'?: string;
        'ok-variant'?: 'primary' | 'danger';
        'hide-footer'?: boolean;
      };
      'obox-popconfirm': OboxBaseProps & {
        title?: string;
        description?: string;
        'ok-text'?: string;
        'cancel-text'?: string;
        'ok-variant'?: 'primary' | 'danger';
        placement?: 'top' | 'bottom';
      };
      'obox-progress': OboxBaseProps & {
        percent?: number | string;
        status?: 'normal' | 'success' | 'exception';
        'show-info'?: boolean | 'true' | 'false';
        size?: 'sm' | 'md';
        type?: 'line' | 'circle';
      };
      'obox-result': OboxBaseProps & {
        status?: 'info' | 'success' | 'warning' | 'error';
        title?: string;
        subtitle?: string;
      };
      'obox-skeleton': OboxBaseProps & {
        rows?: number | string;
        avatar?: boolean;
        title?: boolean | 'true' | 'false';
        active?: boolean | 'true' | 'false';
      };
      'obox-spin': OboxBaseProps & {
        size?: 'sm' | 'md' | 'lg';
        tip?: string;
        spinning?: boolean | 'true' | 'false';
      };
    }
  }
}
