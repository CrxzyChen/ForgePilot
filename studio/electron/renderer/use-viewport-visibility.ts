import { useEffect, useState, type RefObject } from "react";

/** Presentation-only visibility: never pauses or advances the simulation. */
export function useViewportVisibility(ref: RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let intersecting = false;
    const update = () =>
      setVisible(
        intersecting &&
          document.visibilityState === "visible" &&
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility !== "hidden",
      );
    const observer = new IntersectionObserver((entries) => {
      const entry = entries.find((e) => e.target === element);
      if (!entry) return;
      intersecting =
        entry.isIntersecting &&
        entry.intersectionRect.width > 0 &&
        entry.intersectionRect.height > 0;
      update();
    });
    observer.observe(element);
    // Visibility can change without geometry changing (for example a dock tab).
    const styles = new MutationObserver(update);
    for (
      let ancestor: HTMLElement | null = element;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      styles.observe(ancestor, {
        attributes: true,
        attributeFilter: ["class", "style", "hidden"],
      });
    }
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      styles.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [ref]);
  return visible;
}
