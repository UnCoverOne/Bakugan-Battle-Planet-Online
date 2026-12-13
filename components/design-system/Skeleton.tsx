"use client";
import { useLayoutEffect, useRef, useState, type HTMLAttributes } from "react";
import styles from "./Skeleton.module.css";

export function Skeleton({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    // All placeholders follow the same document clock, including late arrivals.
    for (const animation of ref.current?.getAnimations?.() ?? []) animation.startTime = 0;
  }, []);
  return <i ref={ref} aria-hidden="true" className={styles.block + " " + className} />;
}

export function SkeletonRows({ height, count = 6 }: { height: number; count?: number }) {
  return (
    <div aria-hidden="true" className={styles.rows}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} style={{ height }}>
          <Skeleton className={styles.icon} />
          <Skeleton className={styles.line} />
          <Skeleton className={styles.end} />
        </div>
      ))}
    </div>
  );
}

/** Keep geometry and artwork in the same slot. A keyed frame starts clean when
 * a different printing replaces an image, even if the outer tile is retained. */
export function ArtworkFrame({ source, ...props }: HTMLAttributes<HTMLSpanElement> & { source: string }) {
  return <ArtworkSlot key={source} {...props} />;
}

function ArtworkSlot({ children, ...props }: HTMLAttributes<HTMLSpanElement>) {
  const frame = useRef<HTMLSpanElement>(null);
  const [pending, setPending] = useState(true);
  useLayoutEffect(() => {
    const image = frame.current?.querySelector("img");
    if (!image) {
      setPending(false);
      return;
    }
    let disposed = false;
    const finish = () => {
      if (!disposed && image.complete) setPending(false);
    };
    // Allow CardArt's error handler to switch to the missing-art asset first.
    const failed = () => queueMicrotask(finish);
    image.addEventListener("load", finish);
    image.addEventListener("error", failed);
    finish();
    return () => {
      disposed = true;
      image.removeEventListener("load", finish);
      image.removeEventListener("error", failed);
    };
  }, []);
  return (
    <span {...props} ref={frame} data-artwork-state={pending ? "loading" : "ready"}>
      {children}
      {pending && <Skeleton className={styles.cover} />}
    </span>
  );
}
