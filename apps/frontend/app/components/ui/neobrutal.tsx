import React from "react";
import { cn } from "~/lib/utils";

export const NB_COLORS = {
  cream: "#FFF8E7",
  yellow: "#FFD400",
  pink: "#FF6FA5",
  blue: "#6EC1FF",
  green: "#A3FF66",
  white: "#FFFFFF",
  black: "#111111",
} as const;

export type NBColor = keyof typeof NB_COLORS;

/** Shared border + subtle hard-shadow classes so every surface stays crisp and minimal. */
export const nbBorder = "border-[1.5px] border-[#111111]";
export const nbBorderThin = "border border-[#111111]/80";
export const nbShadow = "shadow-[2px_2px_0px_0px_#111111]";
export const nbShadowSm = "shadow-[1px_1px_0px_0px_#111111]";
export const nbShadowLg = "shadow-[3px_3px_0px_0px_#111111]";

/** Press-down interaction: shadow tucks in slightly on hover/active. */
export const nbPress =
  "transition-all hover:shadow-[1px_1px_0px_0px_#111111] hover:translate-x-[1px] hover:translate-y-[1px] active:shadow-none active:translate-x-[2px] active:translate-y-[2px]";

/** Class string for a bordered form input/select/textarea. */
export const nbInputClass =
  "w-full px-3.5 py-2 rounded-lg border-[1.5px] border-[#111111] bg-white text-black placeholder-black/35 text-sm font-medium focus:outline-none focus:bg-[#FFFDF6] transition-colors";

/** Clean label to pair with nbInputClass. */
export const nbLabelClass = "block text-xs font-semibold text-black/65 tracking-wide mb-1.5";

const NB_BG_CLASSES: Record<NBColor, string> = {
  cream: "bg-[#FFF8E7] text-black",
  yellow: "bg-[#FFD400] text-black",
  pink: "bg-[#FF6FA5] text-black",
  blue: "bg-[#6EC1FF] text-black",
  green: "bg-[#A3FF66] text-black",
  white: "bg-white text-black",
  black: "bg-[#111111] text-white",
};

/** Class string for a minimal neobrutal button/CTA — apply to <button>, <Link>, or <a> alike. */
export function nbButtonClass(
  opts: { color?: NBColor; size?: "sm" | "md"; className?: string } = {},
) {
  const { color = "yellow", size = "md", className } = opts;
  return cn(
    "inline-flex items-center justify-center font-semibold rounded-lg",
    NB_BG_CLASSES[color],
    nbBorder,
    nbShadow,
    nbPress,
    "disabled:opacity-50 disabled:pointer-events-none",
    size === "sm" ? "text-xs px-3 py-1.5" : "text-sm px-5 py-2.5",
    className,
  );
}

type NBButtonProps = React.ComponentProps<"button"> & {
  color?: NBColor;
  size?: "sm" | "md";
};

/** Real <button> element for actions (not navigation) — for links/CTAs use nbButtonClass instead. */
export function NBButton({
  color = "yellow",
  size = "md",
  className,
  style,
  ...props
}: NBButtonProps) {
  return (
    <button
      className={nbButtonClass({ color, size, className })}
      style={{ backgroundColor: NB_COLORS[color], ...style }}
      {...props}
    />
  );
}

type NBCardProps = React.ComponentProps<"div"> & {
  color?: NBColor;
  shadow?: "none" | "sm" | "md" | "lg";
  as?: "div" | "li" | "article";
};

/** Bordered, subtly shadowed surface — the base building block for cards and list rows. */
export function NBCard({
  color = "white",
  shadow = "md",
  as = "div",
  className,
  style,
  ...props
}: NBCardProps) {
  const shadowClass =
    shadow === "none" ? "" : shadow === "sm" ? nbShadowSm : shadow === "lg" ? nbShadowLg : nbShadow;
  const Tag = as as React.ElementType;
  return (
    <Tag
      className={cn("rounded-lg", nbBorder, shadowClass, className)}
      style={{ backgroundColor: NB_COLORS[color], ...style }}
      {...props}
    />
  );
}

type NBBadgeProps = React.ComponentProps<"span"> & {
  color?: NBColor;
};

/** Small bordered pill — status tags, plan name chips, etc. */
export function NBBadge({ color = "yellow", className, style, ...props }: NBBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold text-black",
        nbBorderThin,
        className,
      )}
      style={{ backgroundColor: NB_COLORS[color], ...style }}
      {...props}
    />
  );
}
