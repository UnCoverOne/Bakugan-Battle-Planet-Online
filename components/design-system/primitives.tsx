"use client";

import type {ButtonHTMLAttributes, ElementType, HTMLAttributes, ReactNode} from "react";

const join = (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(" ");

type SurfaceProps = HTMLAttributes<HTMLElement> & {
  as?: ElementType;
  elevation?: "flat" | "raised" | "overlay";
};

export function Surface({as: Tag = "section", className, elevation = "raised", ...props}: SurfaceProps) {
  return <Tag {...props} data-ui="surface" className={join("bb-panel", elevation === "flat" && "bb-panel--flat", elevation === "overlay" && "bb-panel--overlay", className)} />;
}

type ButtonTone = "primary" | "secondary" | "save" | "danger" | "quiet";
const BUTTON_TONE: Record<ButtonTone, string> = {
  primary: "bb-button--primary",
  secondary: "",
  save: "bb-button--blue",
  danger: "bb-button--danger",
  quiet: "bb-button--quiet",
};

export function ActionButton({tone = "primary", size = "standard", className, type = "button", ...props}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: ButtonTone;
  size?: "standard" | "compact" | "icon";
}) {
  return <button {...props} type={type} data-ui="action-button" className={join("bb-button", BUTTON_TONE[tone], size !== "standard" && "bb-button--"+size, className)} />;
}

export function StatusChip({tone = "neutral", className, ...props}: HTMLAttributes<HTMLSpanElement> & {
  tone?: "neutral" | "info" | "success" | "warning" | "danger";
}) {
  return <span {...props} data-ui="status-chip" data-tone={tone} className={join("bb-status", className)} />;
}

export function Tabs({label, className, ...props}: HTMLAttributes<HTMLElement> & {label: string}) {
  return <nav {...props} data-ui="tabs" className={join("bb-tabs", className)} aria-label={label} />;
}

export function Field({label, hint, className, children}: {label: ReactNode; hint?: ReactNode; className?: string; children: ReactNode}) {
  return <label data-ui="field" className={join("bb-form-field", className)}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
