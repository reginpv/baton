<!-- Managed by baton: `{{batonCmd}} sync` rewrites everything between the baton:begin and baton:end markers, so an edit here is lost. To add a rule, or to change one for this project, write it under "Project rules" below and name the stack rule it replaces. -->

## Components

- Default to Server Components. Add `'use client'` only for state, effects, a client store or a browser API.
- A Server Component never imports a client-only library. A Client Component never imports a secret or a `server-only` module.
- Reuse the project's UI kit before writing raw markup or adding a library primitive. A component the kit lacks goes into the kit, not styled inline in one feature. shadcn/ui primitives are added with the shadcn CLI, not hand-rolled.
- Props are declared with `type`.
- Conditional classes go through `cn()`, never string concatenation.
- One icon library, `lucide-react`. Size an icon with a class, not a pixel prop.
- No new npm package before checking that an existing dependency doesn't already cover it.
- No raw `<script>` in JSX: use `next/script`. A `beforeInteractive` script goes only in the root layout.
- No `dangerouslySetInnerHTML`, except on HTML the app has already sanitised.

## Styling with Tailwind

- Tailwind utilities for layout and spacing. The project's component classes (in `@layer components`) for the pieces that repeat: buttons, fields, cards, badges, alerts. Check them before writing a new one.
- Colours, fonts, radius and shadows come from the tokens in `globals.css` (its `@theme` block), described in `{{docs.dir}}/rules-brand.md`. Never a hex, an oklch or a raw Tailwind palette colour in a component. A colour with no token gets a new token, with its dark value, in the same change.
- The dark theme comes from the tokens. Don't write `dark:` variants for ordinary colours.
- Sizes are in rem. Prefer a spacing-scale utility (`h-4.5`, `py-3.25`). An arbitrary value is written in rem (`text-[0.6875rem]`, not `text-[11px]`). Hairlines (borders, rings, shadows) stay in px.
- Font sizes come from the type scale (`text-sm`, `text-2xl`), never an arbitrary size.
- Fonts load once, through `next/font` in the root layout.
- Inline `style` is only for values computed at runtime, never for a design decision.
- No `@apply` outside a `@layer` block. Don't hand-write a class Tailwind already generates: extend `@theme`.
- Every `var(--x)` resolves: it's a declared token, a Tailwind theme variable, a `next/font` variable or set inline, or it has a fallback (`var(--x, 1rem)`).

## Forms

- A form's rules live once, as a zod schema that the form and its server action both import.
- Validate in the browser first: stop the submit, show each error under its field and move focus to the first one. The server validates again every time.
- A field error renders next to its field, with `aria-invalid` and `aria-describedby`. An error that isn't about one field goes in an alert by the submit button. Never a toast for a validation error.
- A fresh form shows no errors before its first submit. After that, an error clears as soon as the person fixes the field.
- The submit button stays clickable. Validate on submit, rather than disabling the button to hint that something's missing.
- A form submitted by JavaScript still says `method="post"`, so that with JavaScript off its fields never land in the URL.
- With `useActionState`, keep `action={action}` on the form, and in `onSubmit` prevent the default, validate, then call `startTransition(() => action(formData))`. A failed submit then doesn't wipe what the person typed.

## Writes and feedback

- Every write a person starts shows a toast when it succeeds and when it fails, with the action's own message. Field errors still go next to the field.
- While a write is pending, the form, row or block it affects looks disabled, and its controls are really `disabled`, not just styled that way.
- An optimistic change is replaced by the server's answer and rolled back if the server refuses, so nothing shows twice. Don't remove a row before its delete is confirmed.
- A one-off effect of an action's result (navigate, close, flash a message) runs once per result. Next keeps hidden pages alive and re-runs their effects, so keep the handled result in a `useRef`, or do the work in the submit handler.

## Page speed

- Reads happen on the server. A session or data read never sits at the top of a `layout.tsx` or `page.tsx`: it goes in a small async component inside `<Suspense>`, so the route sends its shell at once.
- Every page has a skeleton shaped like it, in `loading.tsx`, used as its `<Suspense fallback>` too.
- Don't fetch the same data twice. Pass down as props what the page already read.
- A heavy client library (a chart, a rich-text editor) loads with `next/dynamic` once it's on screen, with a placeholder of the same height.

## Numbers and dates

- Counts and amounts have thousands separators and are formatted with an explicit locale. Never a bare `toLocaleString()`, which follows the browser's language and won't match the server render.
- Dates are formatted with an explicit format.
- A missing value in a table or a stat is a hyphen (`-`).

## Checking UI

- Most UI has no automated check. A UI change is looked at in a browser as well as tested, and the report says so when that couldn't be done.
