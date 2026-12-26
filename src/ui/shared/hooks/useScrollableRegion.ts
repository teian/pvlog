import { useEffect, useRef, useState, type RefObject } from "react";

/** Reference and attributes of a container that may scroll sideways. */
export interface ScrollableRegion<T extends HTMLElement> {
  /** Reference to put on the scrolling container. */
  ref: RefObject<T | null>;
  /** Zero while the content is wider than the container, otherwise undefined. */
  tabIndex: 0 | undefined;
}

/**
 * Lets the keyboard reach a container while its content is wider than it is.
 *
 * Without a focusable element inside, such a container could be scrolled with a
 * pointer only. It is no tab stop as long as everything fits.
 *
 * @returns The reference and the tab index for the container.
 */
export function useScrollableRegion<
  T extends HTMLElement,
>(): ScrollableRegion<T> {
  const ref = useRef<T>(null);
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const container = ref.current;
    if (!container) return undefined;
    const measure = () => {
      setScrollable(container.scrollWidth > container.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    if (container.firstElementChild)
      observer.observe(container.firstElementChild);
    return () => {
      observer.disconnect();
    };
  }, []);
  return { ref, tabIndex: scrollable ? 0 : undefined };
}
