# Brand and design rules

The visual identity of {{project.name}}. The source of truth is `globals.css` (usually `src/app/globals.css`): its `@theme` block, `:root`, and the dark theme's block. This page says what each token is for and when to use it. The values live in the CSS, so change them there, never in a component.

_`/setup` fills this page in from the code. Until then, each section says what belongs in it._

## Brand tokens

_Each `--brand-*` token: its light value, what it's for, and its Tailwind utility. Every token is mirrored into a `--color-brand-*` entry in `@theme`, or it generates no class. Status colours (success, danger, warning, info) come as sets of background, text and border, used together._

## shadcn token layer

_If shadcn/ui is set up (`components.json`): its tokens (`--background`, `--primary`, `--ring`, …), and that they're for the generated primitives only._

## Dark theme

_How dark is switched on (a `.dark` class on `<html>`, a setting, the system), that every token has a dark value, and what stays light (printing, emails)._

## Typography

_The fonts, how they load (`next/font` in the root layout), the utility for each (`font-sans`, `font-heading`), and the type scale._

## Spacing and radius

_The radius scale, if it replaces Tailwind's, and which step each component uses. Buttons and fields that sit side by side share a height and a radius._

## Units

_The root font size, rem for every size, and the px exceptions (hairlines, email HTML, geometry computed in JavaScript)._

## Documented exceptions

_Hard-coded colours that stay on purpose, each with why: chart libraries that need literal values, third-party brand colours, colours a person picks._

## Hard constraints

- Token values live in `globals.css`. Change them there, not in a component.
- A new font changes its `next/font` loader and its `--font-*` token in the same change.
- A new `--brand-*` token gets its `--color-brand-*` mirror and its dark value in the same change.
