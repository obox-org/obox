/**
 * obox Built-in UI Component Library (`@obox/api`)
 *
 * All components strictly follow `/DESIGN.md`:
 *   - 100% semantic `--wb-*` CSS custom properties (works across Dark, Light, and Liquid Glass themes)
 *   - Calm workbench aesthetics: crisp 1px borders, tabular numerals, zero decorative pill clutter
 *   - Accessible keyboard and ARIA semantics
 */

import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

/* -------------------------------------------------------------------------- */
/*  OboxButton                                                                */
/* -------------------------------------------------------------------------- */

export type OboxButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type OboxButtonSize = 'xs' | 'sm' | 'md';

export interface OboxButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: OboxButtonVariant;
  size?: OboxButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

export function OboxButton({
  variant = 'secondary',
  size = 'sm',
  loading = false,
  icon,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: OboxButtonProps) {
  const sizeCls =
    size === 'xs'
      ? 'h-6 px-2 text-[11px] gap-1'
      : size === 'md'
        ? 'h-9 px-4 text-xs gap-2'
        : 'h-7 px-3 text-xs gap-1.5';

  const variantCls =
    variant === 'primary'
      ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] border border-transparent hover:bg-[var(--wb-accent-hover)] font-medium'
      : variant === 'danger'
        ? 'bg-red-500/12 text-red-400 border border-red-500/35 hover:bg-red-500/20 font-medium'
        : variant === 'ghost'
          ? 'bg-transparent text-[var(--wb-text-secondary)] border border-transparent hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
          : 'bg-[var(--wb-surface)] text-[var(--wb-text)] border border-[var(--wb-border-strong)] hover:bg-[var(--wb-surface-hover)]';

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${sizeCls} ${variantCls} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : icon}
      {children}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  OboxInput & OboxSearchInput                                               */
/* -------------------------------------------------------------------------- */

export interface OboxInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string;
  hint?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
  inputSize?: 'sm' | 'md';
}

export function OboxInput({
  label,
  hint,
  error,
  leftIcon,
  rightSlot,
  inputSize = 'sm',
  className = '',
  ...rest
}: OboxInputProps) {
  const padY = inputSize === 'md' ? 'py-2' : 'py-1.5';
  return (
    <label className="flex flex-col gap-1 w-full">
      {label && <span className="text-[11px] font-medium text-[var(--wb-text-secondary)]">{label}</span>}
      <div className="relative flex items-center">
        {leftIcon && (
          <span className="absolute left-2.5 text-[var(--wb-text-muted)] pointer-events-none flex items-center">
            {leftIcon}
          </span>
        )}
        <input
          className={`w-full rounded-md border bg-[var(--wb-input-bg)] text-xs text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none transition-colors ${padY} ${
            leftIcon ? 'pl-8' : 'px-2.5'
          } ${rightSlot ? 'pr-8' : 'pr-2.5'} ${
            error
              ? 'border-red-500/60 focus:border-red-400'
              : 'border-[var(--wb-border-strong)] focus:border-[var(--wb-accent)]'
          } ${className}`}
          {...rest}
        />
        {rightSlot && <span className="absolute right-2 flex items-center">{rightSlot}</span>}
      </div>
      {error ? (
        <span className="text-[11px] text-red-400">{error}</span>
      ) : hint ? (
        <span className="text-[11px] text-[var(--wb-text-muted)]">{hint}</span>
      ) : null}
    </label>
  );
}

export interface OboxSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}

export function OboxSearchInput({
  value,
  onChange,
  placeholder = 'Search...',
  className = '',
  autoFocus = false,
}: OboxSearchInputProps) {
  return (
    <OboxInput
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      autoFocus={autoFocus}
      leftIcon={<Search className="w-3.5 h-3.5" />}
      rightSlot={
        value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            className="p-0.5 rounded text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        ) : undefined
      }
      className={className}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  OboxSelect (Unified Connected Custom Dropdown)                            */
/* -------------------------------------------------------------------------- */

export interface OboxSelectOption {
  value: string;
  label: string;
  description?: string;
  fontFamily?: string;
  disabled?: boolean;
}

export interface OboxSelectProps {
  id?: string;
  name?: string;
  label?: string;
  options: OboxSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  maxListHeight?: number;
  dropdownMinWidth?: number;
  className?: string;
  wrapperClassName?: string;
  dropdownClassName?: string;
  title?: string;
  'aria-label'?: string;
}

interface DropdownLayout {
  left: number;
  top?: number;
  bottom?: number;
  width: number;
  placement: 'down' | 'up';
  maxHeight: number;
}

export function OboxSelect({
  id,
  label,
  options,
  value,
  onChange,
  placeholder,
  disabled = false,
  size = 'md',
  searchable = false,
  searchPlaceholder = '搜索选项...',
  emptyText = '无匹配项',
  maxListHeight = 256,
  dropdownMinWidth,
  className = '',
  wrapperClassName = '',
  dropdownClassName = '',
  title,
  'aria-label': ariaLabel,
}: OboxSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [layout, setLayout] = useState<DropdownLayout | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.description && opt.description.toLowerCase().includes(q)),
    );
  }, [options, search]);

  const computeLayout = useCallback((): DropdownLayout | null => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return null;
    const rect = trigger.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const spaceBelow = viewportH - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const estimatedPanelH = Math.min(maxListHeight, Math.max(44, options.length * 32 + 12)) + (searchable ? 42 : 8);
    const placement: 'down' | 'up' =
      spaceBelow >= Math.min(estimatedPanelH, 160) || spaceBelow >= spaceAbove ? 'down' : 'up';
    const availableSpace = placement === 'down' ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(96, Math.min(maxListHeight, availableSpace - (searchable ? 44 : 12)));
    const panelWidth = Math.max(rect.width, dropdownMinWidth ?? 0);
    const clampedLeft = Math.max(8, Math.min(rect.left, viewportW - panelWidth - 8));

    if (placement === 'down') {
      return {
        left: clampedLeft,
        top: rect.bottom - 1,
        width: panelWidth,
        placement: 'down',
        maxHeight,
      };
    }
    return {
      left: clampedLeft,
      bottom: viewportH - rect.top - 1,
      width: panelWidth,
      placement: 'up',
      maxHeight,
    };
  }, [dropdownMinWidth, maxListHeight, options.length, searchable]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setSearch('');
  }, []);

  const handleSelect = useCallback(
    (opt: OboxSelectOption) => {
      if (opt.disabled) return;
      onChange(opt.value);
      closeMenu();
      triggerRef.current?.focus();
    },
    [closeMenu, onChange],
  );

  useLayoutEffect(() => {
    if (!open) return;
    setLayout(computeLayout());
  }, [computeLayout, open]);

  useEffect(() => {
    if (!open) return;
    const selectedIdx = filteredOptions.findIndex((o) => o.value === value && !o.disabled);
    const firstEnabled = filteredOptions.findIndex((o) => !o.disabled);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : firstEnabled);
  }, [filteredOptions, open, value]);

  useEffect(() => {
    if (!open) return;
    if (searchable) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
    requestAnimationFrame(() => {
      const list = listRef.current;
      if (!list) return;
      const selectedEl = list.querySelector<HTMLElement>('[data-selected="true"]');
      if (selectedEl) {
        selectedEl.scrollIntoView({ block: 'nearest' });
      }
    });
  }, [open, searchable]);

  useEffect(() => {
    if (!open) return;

    const handleOutsideMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      closeMenu();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu();
        triggerRef.current?.focus();
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => {
          if (filteredOptions.length === 0) return -1;
          for (let step = 1; step <= filteredOptions.length; step += 1) {
            const next = (prev + step + filteredOptions.length) % filteredOptions.length;
            if (!filteredOptions[next]?.disabled) return next;
          }
          return prev;
        });
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => {
          if (filteredOptions.length === 0) return -1;
          for (let step = 1; step <= filteredOptions.length; step += 1) {
            const next = (prev - step + filteredOptions.length) % filteredOptions.length;
            if (!filteredOptions[next]?.disabled) return next;
          }
          return prev;
        });
        return;
      }
      if (event.key === 'Home') {
        event.preventDefault();
        const first = filteredOptions.findIndex((o) => !o.disabled);
        if (first >= 0) setActiveIndex(first);
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        for (let idx = filteredOptions.length - 1; idx >= 0; idx -= 1) {
          if (!filteredOptions[idx]?.disabled) {
            setActiveIndex(idx);
            break;
          }
        }
        return;
      }
      if (event.key === 'Enter' && activeIndex >= 0 && activeIndex < filteredOptions.length) {
        event.preventDefault();
        const chosen = filteredOptions[activeIndex];
        if (chosen && !chosen.disabled) {
          handleSelect(chosen);
        }
      }
    };

    const handleViewportChange = (event: Event) => {
      if (event.type === 'scroll' && panelRef.current && event.target instanceof Node) {
        if (panelRef.current.contains(event.target)) return;
      }
      setLayout(computeLayout());
    };

    document.addEventListener('mousedown', handleOutsideMouseDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [activeIndex, closeMenu, computeLayout, filteredOptions, handleSelect, open]);

  const placement = layout?.placement ?? 'down';
  const sizeCls =
    size === 'sm'
      ? 'h-7 px-2.5 text-[11px] gap-1.5'
      : 'h-8 px-3 text-xs gap-2';

  const triggerRadiusCls = !open
    ? 'rounded-md'
    : placement === 'down'
      ? 'rounded-t-md rounded-b-none'
      : 'rounded-b-md rounded-t-none';

  const triggerEl = (
    <button
      ref={triggerRef}
      id={id}
      type="button"
      role="combobox"
      aria-expanded={open}
      aria-haspopup="listbox"
      aria-label={ariaLabel ?? label}
      title={title ?? selectedOption?.label}
      disabled={disabled}
      onClick={() => {
        if (disabled) return;
        setOpen((prev) => !prev);
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === ' ')) {
          e.preventDefault();
          setOpen(true);
        }
      }}
      className={`inline-flex items-center justify-between text-left border transition-colors outline-none select-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${sizeCls} ${triggerRadiusCls} ${
        open
          ? 'border-[var(--wb-accent)]/80 bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] relative z-20'
          : 'border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] hover:bg-[var(--wb-surface-hover)]/55 text-[var(--wb-text)]'
      } ${className}`}
    >
      <span
        className={`truncate min-w-0 flex-1 ${
          selectedOption ? 'text-[var(--wb-text)]' : 'text-[var(--wb-text-muted)]'
        }`}
        style={selectedOption?.fontFamily ? { fontFamily: selectedOption.fontFamily } : undefined}
      >
        {selectedOption ? selectedOption.label : placeholder ?? ''}
      </span>
      <ChevronDown
        className={`shrink-0 transition-transform duration-150 ${
          size === 'sm' ? 'w-3.5 h-3.5' : 'w-3.5 h-3.5'
        } ${open ? 'rotate-180 text-[var(--wb-accent)]' : 'text-[var(--wb-text-muted)]'}`}
      />
    </button>
  );

  const panelNode =
    open && layout && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={panelRef}
            role="listbox"
            style={{
              position: 'fixed',
              left: `${layout.left}px`,
              width: `${layout.width}px`,
              ...(layout.placement === 'down'
                ? { top: `${layout.top}px` }
                : { bottom: `${layout.bottom}px` }),
              zIndex: 9999,
            }}
            className={`overflow-hidden border border-[var(--wb-accent)]/80 bg-[var(--wb-surface-elevated)] text-[var(--wb-text)] shadow-[0_14px_28px_-8px_rgba(0,0,0,0.22)] dark:shadow-[0_18px_36px_-10px_rgba(0,0,0,0.55)] ${
              layout.placement === 'down'
                ? 'rounded-b-md rounded-t-none border-t-0 obox-dropdown-panel-down'
                : 'rounded-t-md rounded-b-none border-b-0 obox-dropdown-panel-up'
            } ${dropdownClassName}`}
          >
            {layout.placement === 'down' && (
              <div className="h-px mx-2 bg-[var(--wb-border)]/80" aria-hidden="true" />
            )}

            {searchable && (
              <div className="p-1.5 border-b border-[var(--wb-border)]/80">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-[var(--wb-text-muted)] absolute left-2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full h-7 pl-7 pr-6 rounded bg-[var(--wb-input-bg)] border border-[var(--wb-border)] focus:border-[var(--wb-accent)] text-[11px] text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label="Clear search"
                      className="absolute right-1.5 p-0.5 text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              ref={listRef}
              style={{ maxHeight: `${layout.maxHeight}px` }}
              className="overflow-y-auto p-1 flex flex-col gap-0.5"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-2.5 py-3 text-center text-[11px] text-[var(--wb-text-muted)]">
                  {emptyText}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-selected={isSelected ? 'true' : undefined}
                      disabled={opt.disabled}
                      onMouseEnter={() => !opt.disabled && setActiveIndex(idx)}
                      onClick={() => handleSelect(opt)}
                      className={`w-full px-2.5 py-1.5 rounded-[5px] text-left flex items-center justify-between gap-2 transition-colors outline-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        size === 'sm' ? 'text-[11px]' : 'text-xs'
                      } ${
                        isSelected
                          ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)] font-medium'
                          : isActive
                            ? 'bg-[var(--wb-surface-hover)] text-[var(--wb-text)]'
                            : 'text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)] hover:text-[var(--wb-text)]'
                      }`}
                    >
                      <span className="min-w-0 flex-1 flex flex-col">
                        <span
                          className="truncate leading-snug"
                          style={opt.fontFamily ? { fontFamily: opt.fontFamily } : undefined}
                        >
                          {opt.label}
                        </span>
                        {opt.description && (
                          <span className="text-[10.5px] text-[var(--wb-text-muted)] truncate leading-tight mt-0.5">
                            {opt.description}
                          </span>
                        )}
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[var(--wb-accent)] shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {layout.placement === 'up' && (
              <div className="h-px mx-2 bg-[var(--wb-border)]/80" aria-hidden="true" />
            )}
          </div>,
          document.body,
        )
      : null;

  if (!label) {
    return (
      <>
        {triggerEl}
        {panelNode}
      </>
    );
  }

  return (
    <div className={`flex flex-col gap-1 ${wrapperClassName}`}>
      <label htmlFor={id} className="text-[11px] font-medium text-[var(--wb-text-secondary)]">
        {label}
      </label>
      {triggerEl}
      {panelNode}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  OboxSwitch & OboxCheckbox                                                 */
/* -------------------------------------------------------------------------- */

export interface OboxSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
}

export function OboxSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: OboxSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className="inline-flex items-start gap-2.5 text-left cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
    >
      <span
        className={`relative mt-0.5 inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'bg-[var(--wb-accent)] border-[var(--wb-accent)]'
            : 'bg-[var(--wb-input-bg)] border-[var(--wb-border-strong)]'
        }`}
      >
        <span
          className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-3.5' : 'translate-x-0.5'
          }`}
        />
      </span>
      {(label || description) && (
        <span className="flex flex-col gap-0.5 min-w-0">
          {label && <span className="text-xs font-medium text-[var(--wb-text)]">{label}</span>}
          {description && (
            <span className="text-[11px] text-[var(--wb-text-muted)] leading-snug">{description}</span>
          )}
        </span>
      )}
    </button>
  );
}

export interface OboxCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
}

export function OboxCheckbox({ checked, onChange, label, disabled = false }: OboxCheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className="inline-flex items-center gap-2 text-xs text-[var(--wb-text)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
    >
      <span
        className={`w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors ${
          checked
            ? 'bg-[var(--wb-accent)] border-[var(--wb-accent)] text-[var(--wb-accent-fg)]'
            : 'bg-[var(--wb-input-bg)] border-[var(--wb-border-strong)]'
        }`}
      >
        {checked && <Check className="w-3 h-3" />}
      </span>
      {label && <span>{label}</span>}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*  OboxModal                                                                 */
/* -------------------------------------------------------------------------- */

export interface OboxModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export function OboxModal({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-lg',
  footer,
  children,
}: OboxModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${widthClass} max-h-[86vh] rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] shadow-2xl overflow-hidden flex flex-col`}
      >
        <div className="px-4 py-3 border-b border-[var(--wb-border)] bg-[var(--wb-titlebar)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-[var(--wb-text)] truncate">{title}</h3>
            {subtitle && (
              <p className="text-[11px] text-[var(--wb-text-muted)] truncate mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-4">{children}</div>
        {footer && (
          <div className="px-4 py-2.5 border-t border-[var(--wb-border)] bg-[var(--wb-titlebar)] flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  OboxTabs                                                                  */
/* -------------------------------------------------------------------------- */

export interface OboxTabItem {
  id: string;
  label: string;
  icon?: ReactNode;
  count?: number;
}

export interface OboxTabsProps {
  items: OboxTabItem[];
  activeId: string;
  onChange: (id: string) => void;
  variant?: 'underline' | 'segmented';
  className?: string;
}

export function OboxTabs({
  items,
  activeId,
  onChange,
  variant = 'underline',
  className = '',
}: OboxTabsProps) {
  if (variant === 'segmented') {
    return (
      <div
        role="tablist"
        className={`inline-flex items-center p-0.5 rounded-md border border-[var(--wb-border)] bg-[var(--wb-bg)] ${className}`}
      >
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-[5px] transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--wb-surface)] text-[var(--wb-text)] font-medium border border-[var(--wb-border-strong)]'
                  : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] border border-transparent'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className="font-mono text-[10px] text-[var(--wb-text-muted)] tabular-nums">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      className={`flex items-center gap-1 border-b border-[var(--wb-border)] ${className}`}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs border-b-2 -mb-px transition-colors cursor-pointer ${
              active
                ? 'border-[var(--wb-accent)] text-[var(--wb-text)] font-medium'
                : 'border-transparent text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span className="font-mono text-[10px] text-[var(--wb-text-muted)] tabular-nums">
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  OboxPanel, OboxStatCard, OboxEmptyState, OboxBanner, OboxStatusTag        */
/* -------------------------------------------------------------------------- */

export interface OboxPanelProps {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function OboxPanel({
  title,
  description,
  actions,
  children,
  className = '',
}: OboxPanelProps) {
  return (
    <section
      className={`rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] overflow-hidden ${className}`}
    >
      {(title || actions) && (
        <div className="px-4 py-3 border-b border-[var(--wb-border)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h3 className="text-xs font-semibold text-[var(--wb-text)] truncate">{title}</h3>
            )}
            {description && (
              <p className="text-[11px] text-[var(--wb-text-muted)] mt-0.5 leading-snug">
                {description}
              </p>
            )}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export interface OboxStatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ReactNode;
  className?: string;
}

export function OboxStatCard({ label, value, hint, icon, className = '' }: OboxStatCardProps) {
  return (
    <div
      className={`px-3.5 py-2.5 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-1 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--wb-text-muted)]">
        <span className="truncate">{label}</span>
        {icon && <span className="text-[var(--wb-accent)] shrink-0">{icon}</span>}
      </div>
      <div className="text-base font-semibold font-mono tabular-nums text-[var(--wb-text)]">
        {value}
      </div>
      {hint && <div className="text-[11px] text-[var(--wb-text-muted)] truncate">{hint}</div>}
    </div>
  );
}

export interface OboxEmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function OboxEmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: OboxEmptyStateProps) {
  return (
    <div
      className={`py-10 px-4 flex flex-col items-center justify-center text-center gap-2 ${className}`}
    >
      {icon && <div className="text-[var(--wb-text-muted)] mb-0.5">{icon}</div>}
      <div className="text-xs font-semibold text-[var(--wb-text)]">{title}</div>
      {description && (
        <p className="text-[11px] text-[var(--wb-text-muted)] max-w-sm leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="pt-1.5">{action}</div>}
    </div>
  );
}

export type OboxTone = 'info' | 'success' | 'warning' | 'error';

export interface OboxBannerProps {
  tone?: OboxTone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function OboxBanner({
  tone = 'info',
  title,
  children,
  action,
  className = '',
}: OboxBannerProps) {
  const styles =
    tone === 'success'
      ? 'border-emerald-500/35 bg-emerald-500/8 text-emerald-400'
      : tone === 'warning'
        ? 'border-amber-500/35 bg-amber-500/8 text-amber-400'
        : tone === 'error'
          ? 'border-red-500/35 bg-red-500/8 text-red-400'
          : 'border-[var(--wb-border-strong)] bg-[var(--wb-accent-soft)] text-[var(--wb-text)]';

  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
        ? AlertTriangle
        : tone === 'error'
          ? AlertCircle
          : Info;

  return (
    <div
      className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-start justify-between gap-3 ${styles} ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="min-w-0">
          {title && <div className="font-semibold mb-0.5">{title}</div>}
          <div className="text-[11px] leading-relaxed opacity-90">{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export interface OboxStatusTagProps {
  tone?: OboxTone | 'neutral';
  children: ReactNode;
  className?: string;
}

export function OboxStatusTag({ tone = 'neutral', children, className = '' }: OboxStatusTagProps) {
  const cls =
    tone === 'success'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
      : tone === 'warning'
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
        : tone === 'error'
          ? 'border-red-500/40 bg-red-500/10 text-red-400'
          : tone === 'info'
            ? 'border-[var(--wb-accent)] bg-[var(--wb-accent-soft)] text-[var(--wb-accent)]'
            : 'border-[var(--wb-border)] bg-[var(--wb-bg)] text-[var(--wb-text-muted)]';

  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded border leading-tight ${cls} ${className}`}
    >
      {children}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  OboxBreadcrumb, OboxToolbar, OboxSpinner                                  */
/* -------------------------------------------------------------------------- */

export interface OboxBreadcrumbItem {
  label: string;
  onClick?: () => void;
}

export function OboxBreadcrumb({ items }: { items: OboxBreadcrumbItem[] }) {
  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs min-w-0 overflow-x-auto">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <div key={`${item.label}-${idx}`} className="inline-flex items-center gap-1 shrink-0">
            {idx > 0 && <ChevronRight className="w-3 h-3 text-[var(--wb-text-muted)]" />}
            {item.onClick && !isLast ? (
              <button
                type="button"
                onClick={item.onClick}
                className="px-1 py-0.5 rounded text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)] cursor-pointer"
              >
                {item.label}
              </button>
            ) : (
              <span className="px-1 py-0.5 font-medium text-[var(--wb-text)]">{item.label}</span>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function OboxToolbar({
  left,
  right,
  className = '',
}: {
  left?: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`px-3 py-2 border-b border-[var(--wb-border)] bg-[var(--wb-titlebar)] flex items-center justify-between gap-2 flex-wrap ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-wrap">{left}</div>
      <div className="flex items-center gap-2 shrink-0 flex-wrap">{right}</div>
    </div>
  );
}

export function OboxSpinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-[var(--wb-text-muted)]">
      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--wb-accent)]" />
      {label && <span>{label}</span>}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  OboxDataTable                                                             */
/* -------------------------------------------------------------------------- */

export interface OboxDataColumn<T> {
  key: string;
  header: string;
  width?: string;
  align?: 'left' | 'right' | 'center';
  render: (row: T, index: number) => ReactNode;
}

export interface OboxDataTableProps<T> {
  columns: OboxDataColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  selectedKey?: string;
  onRowClick?: (row: T) => void;
  onRowDoubleClick?: (row: T) => void;
  emptyText?: string;
  className?: string;
}

export function OboxDataTable<T>({
  columns,
  rows,
  rowKey,
  selectedKey,
  onRowClick,
  onRowDoubleClick,
  emptyText = 'No data',
  className = '',
}: OboxDataTableProps<T>) {
  return (
    <div
      className={`rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] overflow-auto ${className}`}
    >
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-[var(--wb-titlebar)] border-b border-[var(--wb-border)]">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                style={{ width: col.width }}
                className={`px-3 py-2 text-[11px] font-medium text-[var(--wb-text-muted)] ${
                  col.align === 'right'
                    ? 'text-right'
                    : col.align === 'center'
                      ? 'text-center'
                      : 'text-left'
                }`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--wb-border)]">
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                className="px-3 py-8 text-center text-[var(--wb-text-muted)]"
              >
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((row, idx) => {
              const key = rowKey(row, idx);
              const selected = selectedKey !== undefined && key === selectedKey;
              return (
                <tr
                  key={key}
                  onClick={() => onRowClick?.(row)}
                  onDoubleClick={() => onRowDoubleClick?.(row)}
                  className={`transition-colors ${
                    onRowClick || onRowDoubleClick ? 'cursor-pointer' : ''
                  } ${
                    selected
                      ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                      : 'hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text-secondary)]'
                  }`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-3 py-2 ${
                        col.align === 'right'
                          ? 'text-right tabular-nums'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      }`}
                    >
                      {col.render(row, idx)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  OboxTreeView                                                              */
/* -------------------------------------------------------------------------- */

export interface OboxTreeNode {
  id: string;
  label: string;
  icon?: ReactNode;
  meta?: string;
  children?: OboxTreeNode[];
}

export interface OboxTreeViewProps {
  nodes: OboxTreeNode[];
  selectedId?: string;
  onSelect?: (node: OboxTreeNode) => void;
  defaultExpandedIds?: string[];
  className?: string;
}

export function OboxTreeView({
  nodes,
  selectedId,
  onSelect,
  defaultExpandedIds = [],
  className = '',
}: OboxTreeViewProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(defaultExpandedIds));

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNode = (node: OboxTreeNode, depth: number) => {
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const isExpanded = expanded.has(node.id);
    const isSelected = selectedId === node.id;

    return (
      <div key={node.id}>
        <button
          type="button"
          onClick={() => {
            if (hasChildren) toggle(node.id);
            onSelect?.(node);
          }}
          style={{ paddingLeft: `${depth * 14 + 8}px` }}
          className={`w-full pr-2.5 py-1.5 text-left text-xs rounded-md flex items-center gap-1.5 transition-colors cursor-pointer ${
            isSelected
              ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)] font-medium'
              : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] hover:bg-[var(--wb-surface-hover)]'
          }`}
        >
          <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-[var(--wb-text-muted)]">
            {hasChildren ? (
              isExpanded ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )
            ) : null}
          </span>
          {node.icon && <span className="shrink-0">{node.icon}</span>}
          <span className="truncate flex-1">{node.label}</span>
          {node.meta && (
            <span className="text-[10px] font-mono text-[var(--wb-text-muted)] shrink-0">
              {node.meta}
            </span>
          )}
        </button>
        {hasChildren && isExpanded && (
          <div>{node.children!.map((child) => renderNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  return <div className={`flex flex-col gap-0.5 ${className}`}>{nodes.map((n) => renderNode(n, 0))}</div>;
}

/* -------------------------------------------------------------------------- */
/*  OboxSplitPane                                                             */
/* -------------------------------------------------------------------------- */

export interface OboxSplitPaneProps {
  left: ReactNode;
  right: ReactNode;
  initialLeftWidth?: number;
  minLeftWidth?: number;
  maxLeftWidth?: number;
  className?: string;
}

export function OboxSplitPane({
  left,
  right,
  initialLeftWidth = 240,
  minLeftWidth = 160,
  maxLeftWidth = 440,
  className = '',
}: OboxSplitPaneProps) {
  const [leftWidth, setLeftWidth] = useState(initialLeftWidth);
  const draggingRef = useRef(false);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      setLeftWidth((prev) => Math.max(minLeftWidth, Math.min(maxLeftWidth, prev + e.movementX)));
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [maxLeftWidth, minLeftWidth]);

  return (
    <div className={`flex min-h-0 h-full overflow-hidden ${className}`}>
      <div style={{ width: `${leftWidth}px` }} className="shrink-0 min-h-0 overflow-auto">
        {left}
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        onMouseDown={() => {
          draggingRef.current = true;
        }}
        className="w-1 shrink-0 bg-[var(--wb-border)] hover:bg-[var(--wb-accent)] cursor-col-resize transition-colors"
      />
      <div className="flex-1 min-w-0 min-h-0 overflow-auto">{right}</div>
    </div>
  );
}
