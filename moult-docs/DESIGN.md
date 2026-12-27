# Moult design system

Status: Phase 0 draft, awaiting review. After acceptance, tokens are law (D12).

Source of truth in code:
- `src/lib/tokens/tokens.css`: every raw color, shadow and motion value. The only file in `src/` allowed to contain hex or `rgb()` literals.
- `src/app/globals.css`: maps tokens into the Tailwind theme. The default Tailwind palette, radii, shadows, fonts, type scale and animations are reset to `initial`, so `bg-red-500`, `shadow-lg` or `rounded-2xl` do not compile.
- `src/lib/tokens/index.ts`: typed catalog of the tokens, used by `/dev/design` to render swatches.
- Kitchen sink: `/dev/design` (development only).

## Principles

1. **The content is the product.** Chrome recedes: neutral surfaces, hairline borders, one accent used sparingly for the primary action, focus and links.
2. **Density with air.** The dashboard is a working tool: 13px body, 32px controls, 4px grid. The public site is a reading surface: 16px body, 42rem measure, generous vertical rhythm.
3. **Flat by default.** Depth comes from surface steps (canvas, surface, subtle, muted) and 1px borders. Shadows exist only on things that float: popovers, menus, dialogs, toasts.
4. **Status is color plus text.** Color never carries meaning alone. Every badge has a label, every state change has a toast or inline message.
5. **Nothing decorative.** No gradients, glass, illustrations, or empty hero sections. Empty states are short, specific, and offer the next action.

## Color

Warm neutral gray scale (a hint of yellow-brown, not blue-gray) with an ink blue accent. Light mode is primary. Dark mode is a full token set, not an inversion.

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#faf9f7` | `#121110` | App and page background |
| `surface` | `#ffffff` | `#1a1918` | Cards, tables, inputs, popovers |
| `subtle` | `#f4f3f0` | `#222120` | Hover rows, sidebar active item, code blocks |
| `muted` | `#ebe9e5` | `#2c2a28` | Pressed states, skeletons, neutral badges |
| `fg` | `#1c1a18` | `#f4f2ef` | Primary text |
| `fg-muted` | `#57524c` | `#bab4ad` | Secondary text, labels |
| `fg-subtle` | `#736d66` | `#968f88` | Meta text, icons, input hints |
| `fg-faint` | `#a19b94` | `#6b655f` | Disabled and decorative only, never body text |
| `border` | warm black 10% | warm white 9% | All hairlines |
| `border-strong` | warm black 18% | warm white 16% | Input borders, hover borders |
| `accent` | `#3a4fc4` | `#4c5ed0` | Primary buttons, selected state, focus ring base |
| `accent-text` | `#3a4fc4` | `#9aa7f2` | Links and accent text on surfaces |
| `accent-subtle` / `-fg` | `#eef0fa` / `#2f3f9e` | 16% / `#b3bdf6` | Scheduled badge, selected nav, info callouts |
| `success` family | `#2c7a4b` | `#4fae74` | Published, saved, verified |
| `warning` family | `#a35a06` | `#d9922f` | In review, misconfigured, limits close |
| `danger` family | `#c0342a` | `#c4392f` | Destructive buttons, failed states |
| `danger-text` | `#b8322a` | `#f08a80` | Error messages and destructive menu items on surfaces |
| `ring` | accent 45% | accent 55% | 2px focus outline, 2px offset |
| `overlay` | warm black 32% | black 55% | Dialog backdrop |

Contrast (WCAG 2.2 AA, measured):
- `fg-subtle` on `surface` 5.1:1, on `canvas` 4.9:1, on `subtle` 4.6:1. It is not used for text on `muted` (4.2:1).
- White on `accent` 6.8:1 (light), 5.5:1 (dark). White on `danger` 5.6:1 (light), 5.3:1 (dark).
- Every `*-subtle-fg` on its `*-subtle` background is above 6:1 in both modes.
- `fg-faint` (2.8:1) is restricted to disabled controls and decorative glyphs.

Update status mapping (dashboard and API docs use the same names):

| Status | Badge tone |
|---|---|
| Draft | neutral |
| In review | warning |
| Scheduled | accent |
| Published | success |
| Archived | outline |

## Typography

App: Geist Sans and Geist Mono (via `next/font`).
Public default theme: Newsreader for titles (a text serif with optical sizes, reads as editorial rather than corporate) and Inter for body and UI. Phase 3 replaces this pair with the curated theme font list; this is the default entry.

| Token | Size / line height | Used for |
|---|---|---|
| `text-xs` | 12 / 16 | Badges, keyboard hints, table meta |
| `text-sm` | 13 / 20 | Dashboard body, controls, table cells |
| `text-base` | 14 / 22 | Dialog body, settings descriptions |
| `text-md` | 16 / 26 | Public site body |
| `text-lg` | 18 / 28 | Dashboard page titles, public lede |
| `text-xl` | 22 / 30 | Public h2, dialog headline on site |
| `text-2xl` | 28 / 36 | Public feed entry titles |
| `text-3xl` | 36 / 44 | Public update page title |

Weights: 400 body, 500 for labels, buttons and table titles, 600 for page titles. Headings above 20px use `tracking-tight`. Numbers in tables and dates use `tabular-nums`.

## Spacing and layout

- 4px grid (Tailwind `--spacing: 0.25rem`). Common steps: 4, 8, 12, 16, 24, 32, 48.
- Control heights: 28 (`sm`), 32 (`md`, default), 36 (`lg`). Icon buttons are square at the same heights.
- Sidebar: four labeled groups (Content, Audience, Site, Workspace), 28px rows. Only the nav scrolls on short screens.
- List screens: title and primary action, then one row with the views on the left and search, filter and sort on the right. Active filters show as removable chips below it.
- Editor: full height and flat. The writing surface (`surface`, 768px column with its padding) sits beside a 320px details panel (`canvas`) with a hairline between them. Details are one line each, label left and value right, with no border until hover or focus.
- Dashboard: 240px sidebar, content max 1120px, 24px page padding (16px under 640px).
- Public site: header and feed max 64rem; prose column 42rem.

## Radius

| Token | Value | Use |
|---|---|---|
| `rounded-xs` | 3px | Checkboxes, kbd |
| `rounded-sm` | 4px | Badges, menu items |
| `rounded-md` | 6px | Controls: buttons, inputs, selects, tabs |
| `rounded-lg` | 10px | Cards, tables, dialogs, popovers |
| `rounded-full` | pill | Avatars, status dots, switch |

## Elevation

One shadow token, `shadow-popover`, for popovers, menus, dialogs, tooltips and toasts. Cards and tables use a 1px `border` on `surface` and no shadow.

## Motion

- `--duration-fast` 120ms for hover and color, `--duration-base` 180ms for enter animations, easing `cubic-bezier(0.2, 0, 0, 1)`.
- Popovers and menus `pop-in` (2px rise, 98% scale, fade). Dialogs fade the overlay and pop the panel. Mobile nav sheet slides from the left.
- No exit animations longer than enter. No motion on content load other than skeleton pulse.
- `prefers-reduced-motion` collapses every animation and transition to 1ms.

## Components

All primitives live in `src/components/ui`, built on Radix primitives (behavior and accessibility) with Moult styling. No default shadcn styles are used.

| Primitive | Notes |
|---|---|
| Button | Variants: primary, secondary, ghost, danger, link. Sizes sm, md, lg, icon. Loading state keeps width and shows a spinner, sets `aria-busy`. |
| Input, Textarea | 32px, `border-strong`, `surface` fill. Invalid state via `aria-invalid` turns border danger and pairs with a `FieldError`. |
| Select | Radix Select, popover styling, check on selected item. |
| Checkbox, Switch | Accent fill when on. Switch used only for settings that apply immediately. |
| Dialog, AlertDialog | Max width 480px, 10px radius. Destructive confirmations always use AlertDialog with the action named in the button ("Delete update"), never "OK". |
| DropdownMenu | Items with optional icon, shortcut and danger tone. |
| Command menu | cmdk inside our Dialog. Groups, icons, shortcuts, empty state. Opens on Cmd/Ctrl+K. |
| Table | Bordered `surface` container, `subtle` header, 40px rows, row hover `subtle`, selected row `accent-subtle`. |
| Badge | Tones: neutral, accent, success, warning, danger, outline. Optional status dot. Archived uses outline (neutral text on `muted` would fall below 4.5:1). |
| Toast | Sonner, themed to tokens, bottom-right desktop, top-center mobile. |
| Skeleton | `muted` blocks with pulse. Skeletons match the final layout. |
| EmptyState | Icon, one-line title, one sentence, one primary action. Bordered dashed only when it marks a drop zone. |
| Popover | Small floating forms such as the list filters. Announced as a dialog, so it needs an `aria-label`. |
| Tabs | Underline style for page sections, segmented style for filters. |
| Tooltip | Dark-on-light inverted (`fg` background), 12px, 400ms delay. Used for icon-only buttons and truncated text, never for essential information. |
| Kbd | Mono 11px on `subtle`, used in menus and hints. |

## Reference screens

- `/dev/reference/updates`: the Phase 0 updates list, kept as a record; the real list follows the layout above since D62 (app shell, sidebar, workspace switcher, filters, bulk selection, table, mobile list).
- `/dev/reference/site` and `/dev/reference/site/[slug]`: public default theme feed and update page.

Screenshots at 1440 and 390 widths, light and dark: `moult-docs/screenshots/phase-0/`, produced by `pnpm screenshots`.

## Lint enforcement (Phase 1 wires this into CI)

- ESLint rejects hex color literals and arbitrary Tailwind values (`w-[37px]`, `text-[#333]`) in `src/` outside `src/lib/tokens`. Arbitrary variants such as `data-[state=open]:` stay allowed because Radix exposes state through data attributes.
- Because the Tailwind theme is reset, off-token utilities fail at build time rather than at review time.
