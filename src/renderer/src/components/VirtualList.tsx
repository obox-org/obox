import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export interface VirtualListProps<T> {
  items: readonly T[];
  itemHeight: number;
  overscan?: number;
  maxHeight?: number;
  selectedIndex?: number;
  className?: string;
  innerClassName?: string;
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
}

/**
 * Zero-dependency fixed-row-height virtualized list.
 * Keeps DOM node count O(visible viewport) regardless of list size,
 * automatically scrolls `selectedIndex` into view, and cleans up observers on unmount.
 */
export function VirtualList<T>({
  items,
  itemHeight,
  overscan = 5,
  maxHeight,
  selectedIndex,
  className = '',
  innerClassName = '',
  getKey,
  renderItem,
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(maxHeight ?? 384);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const next = el.clientHeight;
      if (next > 0) setViewportHeight(next);
    };
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [maxHeight, items.length]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof selectedIndex !== 'number' || selectedIndex < 0 || selectedIndex >= items.length) {
      return;
    }
    const itemTop = selectedIndex * itemHeight;
    const itemBottom = itemTop + itemHeight;
    const viewTop = el.scrollTop;
    const viewBottom = viewTop + (el.clientHeight || viewportHeight);
    if (itemTop < viewTop) {
      el.scrollTop = itemTop;
    } else if (itemBottom > viewBottom) {
      el.scrollTop = Math.max(0, itemBottom - (el.clientHeight || viewportHeight));
    }
  }, [itemHeight, items.length, selectedIndex, viewportHeight]);

  const totalHeight = items.length * itemHeight;
  const effectiveViewport = maxHeight ? Math.min(viewportHeight, maxHeight) : viewportHeight;

  const { startIndex, endIndex } = useMemo(() => {
    if (items.length === 0) return { startIndex: 0, endIndex: 0 };
    const start = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
    const visibleCount = Math.ceil(effectiveViewport / itemHeight) + overscan * 2;
    const end = Math.min(items.length, start + visibleCount);
    return { startIndex: start, endIndex: end };
  }, [effectiveViewport, itemHeight, items.length, overscan, scrollTop]);

  const containerStyle: CSSProperties | undefined = maxHeight
    ? { maxHeight: `${maxHeight}px`, height: `${Math.min(totalHeight, maxHeight)}px` }
    : undefined;

  return (
    <div
      ref={containerRef}
      style={containerStyle}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className={`overflow-auto ${className}`}
    >
      <div
        className={`relative w-full ${innerClassName}`}
        style={{ height: `${totalHeight}px` }}
      >
        {items.slice(startIndex, endIndex).map((item, offset) => {
          const index = startIndex + offset;
          return (
            <div
              key={getKey(item, index)}
              style={{
                position: 'absolute',
                top: `${index * itemHeight}px`,
                left: 0,
                right: 0,
                height: `${itemHeight}px`,
              }}
            >
              {renderItem(item, index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
