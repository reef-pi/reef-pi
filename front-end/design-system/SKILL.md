# reef-pi design system

A small, disciplined aquarium controller system. Single green brand. Manrope on plain CSS with `--reefpi-*` tokens (Bootstrap has been removed). Touch-friendly. No emoji, no gradients outside the navbar, no decorative color.

## Quick orientation

- **Tokens:** `colors_and_type.css` (CSS custom properties, `--reefpi-*`)
- **Brand:** `assets/reef-pi-wordmark.svg`, `assets/reef-pi-mark.svg` (Tide Tile logomark), `assets/reef-pi-mark-small.svg` (≤48px)
- **Previews:** `preview/*.html` — one self-contained card per token/component
- **Live app kit:** `ui_kits/reef-pi-app/` — runnable sign-in → dashboard → equipment flow

## Hard rules

1. **One brand green.** Buttons, toggles, active nav states, chart-positive, brand text: `var(--reefpi-color-brand)`. Never invent a second accent.
2. **Navbar is the only gradient.** Everywhere else uses flat fills.
3. **Borders over shadows.** Dashboard grid cells use `1px solid var(--reefpi-color-border-strong)` + `var(--reefpi-radius-md)`. Only the navbar uses a shadow.
4. **44px minimum tap target** on every interactive element — reef-pi runs on a phone beside a wet tank.
5. **Manrope + JetBrains Mono** only. No Inter, no Roboto, no raw component-level font stacks.
6. **No Bootstrap classes.** Bootstrap is gone. Build with the shared primitives in `ui_kits/reef-pi-app/primitives/` (`Button`, `Form` `Field`/`Input`/`Select`, `List`, `Interaction` `Menu`) and plain CSS using `var(--reefpi-*)`. CI's `npm run lint:no-bootstrap` (`front-end/scripts/bootstrap-class-check.mjs`) fails any diff that adds `btn`, `form-control`, `form-group`, `list-group`, `alert`, `custom-select` and the grid/spacing utilities.
7. **Copy is impersonal and object-first.** `Heater Threshold`, `Delete Skimmer ?`, `Oops! Invalid Credentials`. No "we", rarely "you".
8. **No emoji in UI.** Font Awesome 6 for icons, matching the marketing site.

## Logomark

- **Tide Tile** (`assets/reef-pi-mark.svg`): paper tile `#FAFAF7`, waterline and π dot in `#1F8A5B` (tokens `--reefpi-logo-paper` / `--reefpi-logo-ink`, the same in every theme). Shared with the iOS app icon and reef-pi.github.io. In the app use `ui_kits/reef-pi-app/shell/BrandMark.jsx`; at 48px and below use the two-tone reduction (`assets/reef-pi-mark-small.svg`, also the favicon).

## Flags (things that were inferred, not lifted)

- **Font fallback:** Manrope is the primary app face. Century Gothic remains only as a local fallback in the token stack for systems that already have it installed.
- **`#174D16` focus ring**: the repo doesn't pin a focus color — this is a darkened brand green chosen to pass contrast against both the brand gradient and white.
- **Tap target 44px**: repo has no explicit token; 44px is the iOS standard applied here to match the mobile-first reality of the app.

## Token recap

| Token | Value | Use |
|---|---|---|
| `--reefpi-color-brand` | `#27A822` | Primary success, toggle on, brand text |
| `--reefpi-color-brand-dark` | `#267723` | Brand hover |
| `--reefpi-color-brand-alt` | `#1C7E19` | Navbar gradient bottom stop |
| `--reefpi-gradient-brand` | `linear-gradient(180deg, brand 0%, brand-alt 100%)` | Navbar only |
| `--reefpi-color-surface` | `#F5FAF3` | Page bg |
| `--reefpi-color-surface-elevated` | `#FFFFFF` | Cards, list items |
| `data-theme="dark"` surfaces | `#0F1410` / `#1A211A` | Low-light surface and elevated surface |
| `data-theme="actinic"` surfaces | `#05101F` / `#0A1A33` | Reef-blue night surface and elevated surface |
| `--reefpi-color-border` | `#D6E5D0` | Default card/list border |
| `--reefpi-color-border-strong` | `#000000` | Dashboard grid cells only |
| `--reefpi-color-pending` / `-bg` | `#4E5F4E` / `#EEF3EC` | Pending spinner ring and in-flight background |
| `--reefpi-color-error` / `-bg` / `-border` | `#DC3545` / `#FDECEE` / `#F5C6CB` | Error text, background, and border |
| `--reefpi-color-warn` / `-bg` | `#B77400` / `#FFF8E6` | Warning text and background with AA contrast on white |
| `--reefpi-color-success-strong` | `#1E7E34` | Success hover and active state |
| `--reefpi-color-band-safe` / `-warn` / `-critical` | `#D6E5D0` / `#FFE6B0` / `#F5C6CB` | Threshold gauge and sparkline bands |
| `--reefpi-radius-sm` / `-md` | `6px` / `10px` | Nav link / grid cell |
| `--reefpi-shadow-navbar` | `0 2px 8px rgba(31,42,31,.14)` | Navbar only |
| `--reefpi-tap-target-min` | `44px` | All interactive elements |
| `--reefpi-font-app` | `'Manrope', 'Century Gothic', CenturyGothic, Geneva, AppleGothic, system-ui, sans-serif` | All UI |
| `--reefpi-font-mono` | `'JetBrains Mono', ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace` | Tabular readouts |

## When designing new pages

- Start from the live app kit; clone a page file in `ui_kits/reef-pi-app/` and modify.
- Build lists with the `List` primitive (`primitives/List.jsx`), not tables.
- For a data panel, use `.grid-cell` (black border, 10px radius) — don't reinvent card chrome.
- Destructive actions always confirm with the `Confirm` component; the title is `Delete {Thing} ?` and the body is `This action will delete {kind} {Thing}.` Pass `destructive: true` to `confirm()`: the confirm button becomes a danger "Delete" (or the given `confirmLabel`), never a primary "Ok".
- Field errors go under the field through `Field`'s `error` prop. Page-level errors and notices go to the alert center through `front-end/src/utils/alert.js` (`showError`, `showInfo`, `showWarning`, `showSuccess`). Errors open with the literal word **Oops!**.

## File map

```
colors_and_type.css            tokens
assets/                        wordmark + mark + white wordmark
preview/                       one card per token/component (design-system tab)
ui_kits/reef-pi-app/
  index.html                   entry — sign-in then app
  primitives/                  shared components used by the app (Button, Form, List,
                               Interaction, Sparkline, ThresholdGauge, RangeSelector,
                               DetailChart, ToggleSwitch)
  shell/                       Sidebar, BottomNav, BrandMark, EmptyState
  hooks/                       useTimeSeries, useAckMutation, useAlertsStore,
                               useEquipmentToggle, useTheme
  dashboard/                   dashboard tiles
  styles.css                   static kit styles
  App.jsx, Navbar.jsx, SignIn.jsx, Dashboard.jsx, Equipment.jsx, Pages.jsx,
  Primitives.jsx, Summary.jsx  the original static kit (index.html); the live
                               app uses primitives/, shell/ and hooks/ instead
```
