# Design System Specification — Fleet & Telemetry Ops System

> **Source Stitch Project:** `Car Rental Web Design` (`projects/11558703715381078549`)  
> **Design System Asset:** `Fleet & Telemetry Ops System` (`assets/6da9b213beaa49aab7579eaab43546b4`)  
> **Aesthetic Direction:** **Precision Technical Corporate** — high-density SaaS command-and-control interface paired with aerospace/telematics clarity, dual-type discipline (`Inter` + `JetBrains Mono`), and tonal layering with crisp hairline borders.

---

## Screens Inventory (Stitch Project)

| Screen Title | Screen ID | Dimensions | Device |
| :--- | :--- | :--- | :--- |
| **Manajemen Inventaris & Armada** | `324936158e8344f2ba24ff7de785a107` | `3584 × 2266` | `DESKTOP` |
| **Live Telemetry & Security Operations Center** | `4b02bf3eb60d47369503f1bd9800d092` | `2560 × 2314` | `DESKTOP` |
| **Kontrak Sewa & Manajemen Booking** | `fa3dc1896fee46259d6e7c7c8d8c4b84` | `2560 × 4278` | `DESKTOP` |
| **Keuangan & Profitabilitas Armada** | `728847c0d88546e4a704e203370c37f9` | `2560 × 3992` | `DESKTOP` |

---

## 1. Color Palette

The color system separates structural framing (slate/navy), live telematics accents (cyan/sky), health/sync states (emerald), and critical operational overrides (crimson).

### Brand & Accent Tokens

| Role | Token | Hex | Usage |
| :--- | :--- | :--- | :--- |
| **Primary (Override / Operational)** | `overridePrimaryColor` | `#0F172A` | Command Slate: structural framing, primary operational buttons, active nav/dark badges |
| **Primary (Material Token)** | `primary` | `#000000` | High-contrast primary ink / selected map pin fill |
| **On Primary** | `on-primary` | `#FFFFFF` | Text & icons on primary surfaces |
| **Primary Container** | `primary-container` | `#131B2E` | Active sidebar navigation item fill, encrypted stream badge |
| **On Primary Container** | `on-primary-container` | `#7C839B` | Muted text inside primary container |
| **Primary Fixed / Dim** | `primary-fixed` / `primary-fixed-dim` | `#DAE2FD` / `#BEC6E0` | Subtle slate highlights, inverse primary |
| **Secondary (Telemetry Accent)** | `secondary` | `#006591` | Deep telemetry cyan: links, active focus rings, geofence strokes |
| **Secondary (Override / Live Sky)** | `overrideSecondaryColor` / `secondary-container` | `#0EA5E9` / `#39B8FD` | Live GPS ping dots, active vehicle tracking trails, interactive map controls |
| **On Secondary / Container** | `on-secondary` / `on-secondary-container` | `#FFFFFF` / `#004666` | Text on secondary / sky-tinted controls |
| **Secondary Fixed / Dim** | `secondary-fixed` / `secondary-fixed-dim` | `#C9E6FF` / `#89CEFF` | Sky-tinted hover states & telemetry highlights |
| **Tertiary (Diagnostic Emerald)** | `overrideTertiaryColor` / `on-tertiary-container` | `#10B981` / `#009668` | Healthy engine/battery status, `SYNCED` / `LIVE SYNC` indicators, verified trips |
| **Tertiary Container / Fixed** | `tertiary-container` / `tertiary-fixed` / `tertiary-fixed-dim` | `#002113` / `#6FFBBE` / `#4EDEA3` | `ENGINE ON` badge (`#6FFBBE` bg, `#002113` text), live pulsing dot |

### Background, Surface & Text Tokens

| Role | Token | Hex | Usage |
| :--- | :--- | :--- | :--- |
| **Background / Canvas** | `background` / `surface` | `#F8F9FF` | Foundational app canvas (also `#F8FAFC` in base slate guidelines) |
| **Surface Bright** | `surface-bright` | `#F8F9FF` | Hover state for list cards |
| **Surface Container Lowest** | `surface-container-lowest` | `#FFFFFF` | Primary cards, table bodies, telemetry inspector panel |
| **Surface Container Low** | `surface-container-low` | `#EFF4FF` | Sidebar rail, top metrics bar, sub-panels, search inputs |
| **Surface Container** | `surface-container` | `#E5EEFF` | Dividers, chip backgrounds, status footers |
| **Surface Container High** | `surface-container-high` | `#DCE9FF` | Sidebar item hover background |
| **Surface Container Highest / Variant** | `surface-container-highest` / `surface-variant` | `#D3E4FE` | Map placeholder canvas, elevated container accents |
| **Surface Dim** | `surface-dim` | `#CBDBF5` | Dimmed surface state |
| **Inverse Surface / On Inverse** | `inverse-surface` / `inverse-on-surface` | `#213145` / `#EAF1FF` | Dark tooltips / inverted telemetry overlays |
| **Text Primary** | `on-surface` / `on-background` | `#0B1C30` | Primary headings, body text, vehicle plate numbers |
| **Text Secondary / Muted** | `on-surface-variant` | `#45464D` | Labels, timestamps, metadata, secondary descriptions |
| **Neutral** | `overrideNeutralColor` | `#64748B` | Neutral slate icons & secondary indicators |
| **Outline / Hairline Border** | `outline` / `outline-variant` | `#76777D` / `#C6C6CD` | Input borders, structural dividers (`#E2E8F0` in slate mode) |

### Semantic & Alert Tokens

| State | Token / Usage | Background | Text / Icon | Dot / Border |
| :--- | :--- | :--- | :--- | :--- |
| **Critical / Tamper / Cut-Off** | `error` / `error-container` / `on-error-container` | `#FFDAD6` (or `#FEF2F2`) | `#BA1A1A` / `#93000A` (or `#EF4444`) | `#BA1A1A` / `#EF4444` |
| **Active Uplink / Healthy** | Semantic Emerald | `#ECFDF5` | `#10B981` / `#009668` | `#10B981` |
| **Warning / Maintenance / Deviation** | Semantic Amber | `#FFFBEB` | `#F59E0B` | `#F59E0B` |

---

## 2. Typography

Typography uses a **dual-type discipline**:
* **UI & Narrative:** `Inter` (weights `400`, `500`, `600`, `700`) for navigation, labels, headings, and descriptions.
* **Telemetry & Tabular Data:** `JetBrains Mono` (weights `400`, `500`, `600`) for GPS coordinates, VINs, license plates, speeds, timestamps, odometers, and currency values (prevents layout jitter during live updates).

### Type Scale

| Token | Font Family | Size | Weight | Line Height | Letter Spacing | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `display-lg` | `Inter` | `32px` | `700` | `40px` | `-0.02em` | Hero KPI totals, primary page display headers |
| `headline-lg` | `Inter` | `24px` | `600` | `32px` | `-0.015em` | Page section headings |
| `headline-md` | `Inter` | `20px` | `600` | `28px` | `-0.01em` | Panel & modal titles |
| `title-sm` | `Inter` | `16px` | `600` | `24px` | `-0.005em` | Card titles, vehicle model names, nav labels |
| `body-md` | `Inter` | `14px` | `400` | `20px` | `normal` | Default UI prose, table text |
| `body-sm` | `Inter` | `13px` | `400` | `18px` | `normal` | Secondary descriptions, search inputs, compact cells |
| `telemetry-data-lg` | `JetBrains Mono` | `20px` | `600` | `24px` | `-0.02em` | Primary metric card values, speedometer readout, plate headers |
| `telemetry-data-md` | `JetBrains Mono` | `14px` | `500` | `20px` | `normal` | Table numeric cells, list card plate numbers, heading readout |
| `telemetry-data-sm` | `JetBrains Mono` | `12px` | `500` | `16px` | `normal` | Coordinates, battery voltage, timestamps, WSS status, badges |
| `label-caps` | `Inter` | `11px` | `700` | `14px` | `0.06em` | Uppercase micro-labels (`text-transform: uppercase`), table headers, stat headers |

---

## 3. Spacing & Layout Grid

### Spacing Scale (`4px` Base Multiplier)

| Token | Value | Pixels | Usage |
| :--- | :--- | :--- | :--- |
| `space-xs` | `0.25rem` | `4px` | Tight icon gaps, badge padding, compact grid gaps |
| `space-sm` | `0.5rem` | `8px` | Card internal padding (compact), nav item vertical padding |
| `space-md` | `0.75rem` | `12px` | Standard panel padding, nav item horizontal padding |
| `space-lg` | `1rem` | `16px` | Section gaps, standard grid gutter |
| `space-xl` | `1.5rem` | `24px` | Page header horizontal padding (`px-space-xl`), desktop margins |
| `space-2xl` | `2rem` | `32px` | Major section separation |
| `gutter` / `gutter-compact` | `1rem` / `0.5rem` | `16px` / `8px` | Grid column gutters |
| `margin` / `margin-mobile` | `1.5rem` / `1rem` | `24px` / `16px` | Outer container margins |

### Border Radius System (`ROUND_FOUR` — Industrial Soft)

| Token | Design System Value | Tailwind HTML Config | Usage |
| :--- | :--- | :--- | :--- |
| `sm` | `0.125rem` (`2px`) | `DEFAULT` (`0.125rem`) | Micro-chips, compact inline badges |
| `DEFAULT` | `0.25rem` (`4px`) | `lg` (`0.25rem`) | Buttons, inputs, table cells, list cards |
| `md` | `0.375rem` (`6px`) | — | Medium interactive controls |
| `lg` | `0.5rem` (`8px`) | `xl` (`0.5rem`) | Stat cards, surface containers |
| `xl` | `0.75rem` (`12px`) | `full` (`0.75rem`) | Modals, flyout drawers |
| `full` | `9999px` | `rounded-full` | Status dots, avatars, pill indicators |

### Container & Shell Structure
* **Dashboard Shell:**
  * **Left Navigation Rail:** Fixed `w-64` (`256px` expanded; `64px` collapsed on tablet), `bg-surface-container-low` (`#EFF4FF`), subtle elevation `0 1px 8px rgba(0,0,0,0.04)`.
  * **Top Operational Bar:** Fixed `h-16` (`64px` in HTML; `48px` compact spec) spanning `left-64 right-0`, `bg-surface/85 backdrop-blur-xl`, displays Reverb WSS connection status, global search input, active anomaly counter, notifications, and operator profile.
* **3-Column Split Telemetry Workspace:**
  * **Top Metrics Bar:** 5-column responsive grid (`grid-cols-2 md:grid-cols-5 gap-space-xs p-space-sm`).
  * **Left Column (Live Fleet Stream):** Fixed `lg:w-80` (`320px`), `bg-surface-container-low`, `border-r border-surface-container`, scrollable unit cards with `4px` left status accent border.
  * **Center Column (Interactive GIS Map):** `flex-1 relative`, full-height vector/tile map with floating top-right HUD controls and bottom-left avionics coordinate bar.
  * **Right Column (Telemetry Inspector):** Fixed `lg:w-96` (`384px`), `bg-surface-container-lowest`, `border-l border-surface-container`, displays speed gauge, compass heading, ignition, battery voltages, and cut-off controls.
* **Responsive Breakpoints:**
  * `≥1440px` (Desktop Wide): 12-column fluid grid, 3-column split telemetry visible side-by-side.
  * `1024px–1439px` (Desktop/Tablet Landscape): Split panels collapse into tabbed views; sidebar defaults to icon-only (`64px`).
  * `<768px` (Mobile): Single-column stacked cards; tables reflow into status tiles.

### Elevation & Depth
1. **Canvas (`#F8F9FF` / `#F8FAFC`):** Base viewport layer.
2. **Level 1 Surface (`#FFFFFF`):** `1px` hairline border (`#E2E8F0` / `#E5EEFF`) or `shadow-sm`, no heavy drop shadows.
3. **Level 2 Floating Map Controls & Popovers:** `bg-surface-container-lowest/90 backdrop-blur-md`, shadow `0 4px 12px -2px rgba(15, 23, 42, 0.08), 0 2px 4px -1px rgba(15, 23, 42, 0.04)`.
4. **Level 3 Modals & Critical Alert Drawers:** Backdrop `rgba(15, 23, 42, 0.6)` with `backdrop-filter: blur(4px)`, shadow `0 20px 25px -5px rgba(15, 23, 42, 0.2), 0 8px 10px -6px rgba(15, 23, 42, 0.1)`.

---

## 4. UI Component Specifications

### Buttons & Critical Overrides
* **Primary Operational Button:** `bg-[#0F172A]` (or `bg-primary-container`), `text-white`, `rounded` (`4px`), focus ring `ring-1 ring-[#0EA5E9]`.
* **Secondary / Telemetry Action Button:** `border border-[#E2E8F0]`, `text-[#0F172A]`, hover `bg-[#F0F9FF] border-[#0EA5E9]`.
* **Filter Pill Tabs:** `px-2 py-0.5 rounded text-xs font-label-caps uppercase`; active uses `bg-primary-container text-on-primary font-bold`, inactive uses `text-on-surface-variant hover:bg-surface-container`.
* **Map HUD Icon Button:** `w-7 h-7 rounded flex items-center justify-center`, active uses `bg-secondary-container text-on-secondary-container`.
* **Hazardous Override (Engine Cut-Off):** Outlined `#EF4444` (`border-error text-error`), requires **2-second press-and-hold** to open the **Two-Stage Safety Modal** (Phase 1: verifies `speed < 5 km/h` + plate/driver/GPS; Phase 2: requires typing last 4 VIN digits in `JetBrains Mono`).

### Cards & Stat Tiles
* **Telemetry Metric Stat Card:** `p-space-sm bg-surface-container-lowest rounded shadow-sm` (`1px` border). Header has `label-caps` uppercase title + 16px Material icon; body has `telemetry-data-lg` (`20px` bold mono) + unit suffix; footer has `telemetry-data-sm` delta/status with `6px` dot.
* **Fleet Unit List Card:** `p-space-sm rounded bg-surface-container-lowest shadow-sm border-l-4` where left border color encodes state (`border-l-secondary` = moving, `border-l-secondary-container` = idle, `border-l-error` = tamper/overdue, `border-l-outline-variant` = in garage).

### Inputs & Search Controls
* **Top Bar Search Input:** `h-9 w-80 pl-9 pr-space-md bg-surface-container-low text-on-surface placeholder:text-on-surface-variant text-body-sm rounded focus:outline-none focus:ring-1 focus:ring-secondary`.
* **Compact Panel Search Input:** `h-8 w-full pl-8 pr-2 bg-surface-container text-on-surface text-body-sm rounded focus:outline-none`.

### Navigation Patterns
* **Sidebar Nav Item:** `flex items-center gap-space-sm px-space-md py-space-sm rounded transition-colors`.
  * *Active:* `bg-primary-container text-on-primary font-bold shadow-sm` + pulsing `8px` `bg-secondary` dot for live telemetry.
  * *Inactive:* `text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface`.
* **Security & System Footer:** Displays `AES-256 GEOFENCE` + `SYNCED` badge at top, and `UTC System Ping` + `Uptime 99.98%` telemetry widget at bottom of the rail.

### Data Tables & Status Chips
* **Data Table:** `40px` default row height (`32px` dense mode), `#E2E8F0` bottom border; pinned left checkbox/VIN, pinned right action triggers; right-aligned `JetBrains Mono` numeric columns.
* **Status Chips:** `1px` solid border at 20% opacity of semantic color + `6px` pulsing dot (`Active Uplink` `#ECFDF5`/`#10B981`, `Alert/Cut-Off` `#FEF2F2`/`#EF4444`, `Warning` `#FFFBEB`/`#F59E0B`, `AES-256` `#0F172A`/`#FFFFFF`).
