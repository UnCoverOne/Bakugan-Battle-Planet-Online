import type {HTMLAttributes,ReactNode} from "react";
import styles from "./StateLayout.module.css";

export type StateVariant="viewport"|"page"|"section"|"inline"|"drawer";
type Props=Omit<HTMLAttributes<HTMLElement>,"title">&{
  variant?:StateVariant; visual?:ReactNode; title?:ReactNode; description?:ReactNode; actions?:ReactNode; heading?: "h1"|"h2"|"h3"; children?:ReactNode;
};
/** Context-independent composition. The parent owns the background and state. */
export function StateLayout({variant="page",visual,title,description,actions,heading:Heading="h1",children,className,...props}:Props){
  return <section {...props} className={[styles.layout,className].filter(Boolean).join(" ")} data-variant={variant}>
    {visual&&<div className={styles.visual}>{visual}</div>}
    {title&&<Heading className={styles.heading}>{title}</Heading>}
    {description&&<p className={styles.description}>{description}</p>}
    {children}
    {actions&&<div className={styles.actions}>{actions}</div>}
  </section>;
}
