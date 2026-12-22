import {
  useEffect,
  useRef,
  useState,
  type ImgHTMLAttributes,
  type RefObject,
} from 'react';

/**
 * Tracks whether a DOM element is visible in the viewport and whether the document is active.
 * Automatically releases media/canvas resources when scrolled far offscreen or hidden to tray.
 */
export function useOffscreenVisibility(
  targetRef: RefObject<Element | null>,
  rootMargin = '160px',
): boolean {
  const [inViewport, setInViewport] = useState(true);
  const [docVisible, setDocVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  );

  useEffect(() => {
    const onVisibilityChange = () => {
      setDocVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  useEffect(() => {
    const el = targetRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInViewport(entry.isIntersecting);
      },
      { rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootMargin, targetRef]);

  return inViewport && docVisible;
}

/**
 * Releases a <canvas> backing store (width=0, height=0) when scrolled offscreen or hidden,
 * and invokes `onRestore` when it returns to view.
 */
export function useOffscreenCanvasRelease(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  onRestore?: () => void,
  releaseDelayMs = 4000,
): boolean {
  const isVisible = useOffscreenVisibility(canvasRef);
  const wasReleasedRef = useRef(false);

  useEffect(() => {
    if (isVisible) {
      if (wasReleasedRef.current) {
        wasReleasedRef.current = false;
        onRestore?.();
      }
      return;
    }

    const timer = setTimeout(() => {
      const canvas = canvasRef.current;
      if (canvas && (canvas.width > 0 || canvas.height > 0)) {
        canvas.width = 0;
        canvas.height = 0;
        wasReleasedRef.current = true;
      }
    }, releaseDelayMs);

    return () => clearTimeout(timer);
  }, [canvasRef, isVisible, onRestore, releaseDelayMs]);

  return isVisible;
}

export interface LazyImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
  rootMargin?: string;
  releaseWhenOffscreen?: boolean;
  revokeBlobOnUnmount?: boolean;
}

/**
 * On-demand image component that defers decoding until near the viewport
 * and releases the decoded bitmap when offscreen or hidden.
 */
export function LazyImage({
  src,
  alt = '',
  className = '',
  rootMargin = '160px',
  releaseWhenOffscreen = true,
  revokeBlobOnUnmount = false,
  ...rest
}: LazyImageProps) {
  const holderRef = useRef<HTMLSpanElement | null>(null);
  const isVisible = useOffscreenVisibility(holderRef, rootMargin);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  useEffect(() => {
    if (isVisible && !hasLoadedOnce) {
      setHasLoadedOnce(true);
    }
  }, [hasLoadedOnce, isVisible]);

  useEffect(() => {
    return () => {
      if (revokeBlobOnUnmount && src.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(src);
        } catch {
          // Ignore invalid object URL
        }
      }
    };
  }, [revokeBlobOnUnmount, src]);

  const shouldRenderImg = releaseWhenOffscreen ? isVisible : hasLoadedOnce || isVisible;

  return (
    <span ref={holderRef} className="inline-flex items-center justify-center">
      {shouldRenderImg ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          className={className}
          {...rest}
        />
      ) : (
        <span aria-hidden="true" className={`inline-block ${className}`} />
      )}
    </span>
  );
}
