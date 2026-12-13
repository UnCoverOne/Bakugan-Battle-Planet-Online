"use client";
import { createElement, useLayoutEffect, useRef, type HTMLAttributes } from "react";

type Props = HTMLAttributes<HTMLElement> & { as?: "div" | "ul" | "tbody" };

/** Measure the committed layout, including responsive columns and nested scrollers.
 * Preserve reading order on wide grids and compress longer waves into 240 ms. */
function visibleWave(nodes: Element[], root: HTMLElement) {
  let top = 0,
    bottom = window.innerHeight;
  for (let parent = root.parentElement; parent; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowY === "visible") continue;
    const rect = parent.getBoundingClientRect();
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
  }
  const visible = nodes
    .map((node) => ({ node, rect: node.getBoundingClientRect() }))
    .filter(({ rect }) => rect.width && rect.height && rect.bottom > top && rect.top < bottom);
  let rowTop = -Infinity,
    rowStart = 0,
    delay = 0;
  const wave = visible.map(({ node, rect }, index) => {
    if (rect.top > rowTop + 1) {
      rowTop = rect.top;
      if (index) rowStart = Math.max(rowStart + 40, delay + 20);
      delay = rowStart;
    } else delay += 20;
    return { node, delay };
  });
  const scale = 240 / Math.max(240, delay);
  return wave.map((item) => ({ node: item.node, delay: Math.min(240, item.delay * scale) }));
}

export function OrderedList({ as = "div", children, ...props }: Props) {
  const ref = useRef<HTMLElement>(null);
  const previous = useRef<Element[]>([]);
  const running = useRef(new Map<Element, Animation>());

  useLayoutEffect(() => {
    const current = running.current;
    const cancel = () => {
      for (const animation of current.values()) animation.cancel();
      current.clear();
    };
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const observer = new MutationObserver(cancel);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    media.addEventListener("change", cancel);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", cancel);
      cancel();
      previous.current = [];
    };
  }, []);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const nodes = Array.from(root.children);
    const old = previous.current;
    if (nodes.length === old.length && nodes.every((node, i) => node === old[i])) return;
    previous.current = nodes;
    const current = running.current;
    for (const animation of current.values()) animation.cancel();
    current.clear();
    if (
      document.hidden ||
      document.documentElement.dataset.motion === "reduced" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !root.animate
    )
      return;

    // A favorite, quantity update or removal must not replay retained tiles.
    const retained = new Set(old);
    const added = nodes.filter((node) => !retained.has(node));
    const reordered = !added.length && nodes.length === old.length;
    if (!added.length && !reordered) return;
    for (const { node, delay } of visibleWave(reordered ? nodes : added, root)) {
      if (node.contains(document.activeElement)) continue;
      const animation = node.animate(
        [
          { opacity: 0, translate: "0 4px" },
          { opacity: 1, translate: "0 0" },
        ],
        { id: "bb-list-reveal", duration: 180, delay, easing: "cubic-bezier(.2,0,.2,1)", fill: "backwards" },
      );
      current.set(node, animation);
      animation.onfinish = () => {
        if (current.get(node) === animation) current.delete(node);
      };
    }
  });

  return createElement(
    as,
    {
      ...props,
      ref,
      "data-ordered-list": "",
      onFocusCapture(event: React.FocusEvent<HTMLElement>) {
        for (const [node, animation] of running.current) {
          if (node.contains(event.target)) {
            animation.cancel();
            running.current.delete(node);
          }
        }
        props.onFocusCapture?.(event);
      },
    },
    children,
  );
}
