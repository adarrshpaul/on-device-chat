# DESIGN.md: on-device-chat (EdgeOperator widget + demo page)

Extracted 2026-11-01 by Claude Code from the widget's own CSS (`src/index.css` `--eo-*` tokens) and computed styles
on the local demo build. This file stays in `frontend/`, outside `docs/`, so it is not deployed.

## 1. Visual theme

A dark, calm chat panel that floats over any website. Indigo brand family, one soft accent, flat surfaces,
plain-language copy. Before 2026-11-01 a neo-brutalist layer (neon lime `#D4FF00`, pink, purple blocks with hard
black offset shadows) sat on top of the indigo tokens. It was retired on purpose for a friendlier look, and the class
names (`neo-card-*`, `neo-pill-*`, `neo-btn-*`) were kept so markup and tests did not break. Do not bring the lime back.

## 2. Colour roles (dark only; the widget has no light theme)

| Role | Token | Value | Use |
|---|---|---|---|
| Page / panel background | `--eo-bg-dark`, `.g4-window-card` | `#07090e`, `#090d18` | panel body |
| Card | `--eo-bg-card` | `#0d121f` | header, inputs |
| Raised surface | `--eo-bg-raised` / `-hover` | `#121a2b` / `#172036` | routine cards, chips, banners |
| Text | `--eo-text-main` | `#f8fafc` | body |
| Muted text | `--eo-text-muted` / Tailwind `gray-300` | `#94a3b8` / `#d1d5db` | secondary lines (≥ 4.5:1 on raised) |
| Brand | `--eo-primary`, `--eo-primary-hover` | `#6366f1`, `#4f46e5` | launcher (`#4f46e5` + white = 6.3:1) |
| Accent | `--eo-accent` / `-hover` | `#a5b4fc` / `#c7d2fe` | primary actions, active states, links, icons |
| Ink on accent | `--eo-accent-ink` | `#0b1020` | text on accent fills (11:1) |
| Border | `--eo-border`, `--eo-border-hover` | `rgba(255,255,255,.12)`, `rgba(99,102,241,.5)` | hairlines, hover |
| Status | Tailwind `emerald-400`, `amber-400`, `red-300` | | live dot, warnings, errors only |

The demo host page (`index.html`) uses its own `:root` set: `--primary #4f46e5`, `--bg-main #0b0f19`,
`--bg-card #131b2e`.

**Exception:** `.vega-highlight-target` (the outline Vega draws on the *host page's* element) stays high-visibility
lime/cyan, because it must stand out on any website. It is not part of the widget's own UI.

## 3. Typography

Widget: Inter, then system UI fonts. Demo page: system-ui. Monospace only for code, URLs in code blocks and the demo's
telemetry panel. Minimum readable text in the home view: 12 px. Headline 19 px / 700; card titles 14 px / 600.
No serif italics, no decorative underlines, no all-caps labels.

## 4. Components

- **Routine card** (`neo-card-*`): raised surface, 1 px border, 12 px radius, accent icon disc, title + one-line
  description + step count; hover raises 1 px and tints the border.
- **Chip** (`neo-pill-*`): raised surface, 1 px border, full radius.
- **Primary button** (`neo-btn-*`, consent "Download"): accent fill, ink text, 8 px radius, no shadow.
- **Launcher**: flat `#4f46e5`, white label, one elevation shadow.
- **Badges:** "Suggested" marks routines proposed by the decision model. Never "Verified" unless the steps were
  actually checked against the live page (mandate §9).

## 5. Layout and depth

Panel 440 px wide on desktop and a bottom sheet (92 dvh) on phones. One elevation shadow (`--eo-elevation`) for the
floating panel and launcher only, because they float over arbitrary pages. No glow shadows, no gradients, no glass.

## 6. Copy

Plain words, first person from the agent ("I found these routines on this page"). Disclosures stay: model download
size, "runs only in this browser", and that browser speech may use the cloud.

```json design-tokens
{
  "mode": "operate",
  "fonts": ["Inter", "system-ui", "ui-monospace", "monospace"],
  "radii": ["0px", "6px", "8px", "12px", "14px", "16px", "9999px", "3.35544e+07px", "50%"],
  "allow": {
    "shadows": true,
    "pills": true,
    "monospace_ui": false,
    "uppercase_labels": false,
    "gradients": false,
    "glass": false,
    "em_dash": false
  },
  "min_body_px": 12
}
```

## Known gaps

- Studio views (`WorkflowStudio.tsx`, `WorkflowStepEditor.tsx`, `VegaGuideOverlay.tsx`) got the accent swap only.
  They still use 9–11 px labels and some hardcoded dark hexes (`#0c1222`, `#090d18`) and need their own pass.
- `shadows: true` covers the panel and launcher elevation plus Tailwind `shadow-sm` on small controls; trim those later.
