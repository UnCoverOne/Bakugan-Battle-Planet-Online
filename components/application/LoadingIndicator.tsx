import styles from "./LoadingIndicator.module.css";
/** Decorative when paired with a status label; no provider or browser APIs needed. */
export function LoadingIndicator({size="md",tone="accent"}:{size?:"sm"|"md"|"lg";tone?:"accent"|"inherit"}){
  return <span aria-hidden="true" className={styles.indicator} data-size={size} data-tone={tone}/>;
}
export function LoadingStatus({label="Loading…",className}:{label?:string;className?:string}){
  return <span role="status" className={[styles.status,className].filter(Boolean).join(" ")}><LoadingIndicator size="sm"/>{label}</span>;
}
