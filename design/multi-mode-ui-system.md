# Multi-Mode UI System Design
## Solo-Operator AI Command Platform

---

## Philosophy

This is a psychological mode switcher, not a visual theme toggle. Each mode is designed to induce and support a specific mental state:

- **Operator Mode** → Focus, precision, control, execution
- **Creative Mode** → Openness, flow, ideation, exploration

The UI should feel like an extension of cognition—a system you inhabit, not a tool you use.

---

## 1. Color Palettes

### Operator Mode (Dark Console)

```css
/* Core Backgrounds */
--op-bg-primary: #0a0b10;
--op-bg-secondary: #11131a;
--op-bg-tertiary: #181a24;
--op-bg-elevated: #1e212d;
--op-bg-surface: #252836;

/* Core Text */
--op-text-primary: #e8eaed;
--op-text-secondary: #9aa0a6;
--op-text-tertiary: #5f6368;
--op-text-inverse: #0a0b10;

/* Core Accents (Low Saturation, High Recognition) */
--op-accent-primary: #4a9eff;
--op-accent-secondary: #6b8cff;
--op-accent-success: #3cc47a;
--op-accent-warning: #f0a33c;
--op-accent-error: #ff5c5c;
--op-accent-info: #4ab8ff;

/* Structural Elements */
--op-border-subtle: rgba(255, 255, 255, 0.06);
--op-border-default: rgba(255, 255, 255, 0.10);
--op-border-strong: rgba(255, 255, 255, 0.16);
--op-border-focus: rgba(74, 158, 255, 0.5);

--op-shadow-subtle: 0 2px 8px rgba(0, 0, 0, 0.4);
--op-shadow-elevated: 0 8px 24px rgba(0, 0, 0, 0.5);
--op-shadow-floating: 0 16px 48px rgba(0, 0, 0, 0.6);

/* Overlays */
--op-overlay-subtle: rgba(10, 11, 16, 0.6);
--op-overlay-default: rgba(10, 11, 16, 0.8);
--op-overlay-strong: rgba(10, 11, 16, 0.95);
```

### Creative Mode (Light Studio)

```css
/* Core Backgrounds */
--cr-bg-primary: #f7f7f8;
--cr-bg-secondary: #ebebec;
--cr-bg-tertiary: #e0e0e2;
--cr-bg-elevated: #ffffff;
--cr-bg-surface: #f2f2f3;

/* Core Text */
--cr-text-primary: #1a1a1a;
--cr-text-secondary: #5a5a5a;
--cr-text-tertiary: #9a9a9a;
--cr-text-inverse: #f7f7f8;

/* Core Accents (Calm, Warm, Low Intensity) */
--cr-accent-primary: #5b7c99;
--cr-accent-secondary: #7c8a99;
--cr-accent-success: #6b9c7a;
--cr-accent-warning: #c9a36b;
--cr-accent-error: #c96b6b;
--cr-accent-info: #6b8cb5;

/* Structural Elements */
--cr-border-subtle: rgba(0, 0, 0, 0.04);
--cr-border-default: rgba(0, 0, 0, 0.08);
--cr-border-strong: rgba(0, 0, 0, 0.12);
--cr-border-focus: rgba(91, 124, 153, 0.4);

--cr-shadow-subtle: 0 1px 4px rgba(0, 0, 0, 0.04);
--cr-shadow-elevated: 0 4px 16px rgba(0, 0, 0, 0.06);
--cr-shadow-floating: 0 8px 32px rgba(0, 0, 0, 0.08);

/* Overlays */
--cr-overlay-subtle: rgba(247, 247, 248, 0.7);
--cr-overlay-default: rgba(247, 247, 248, 0.85);
--cr-overlay-strong: rgba(247, 247, 248, 0.96);
```

---

## 2. Component Styling Rules

### Global Principles

| Property | Operator Mode | Creative Mode |
|----------|---------------|---------------|
| Border Radius | 2px minimal, 4px cards | 6px minimal, 8px cards |
| Border Style | Solid, precise | Solid, softer |
| Shadows | Sharp, defined | Soft, diffuse |
| Stroke Width | 1px standard | 1px standard |
| Padding | Compact, efficient | Generous, airy |

### Button System

```
Operator Mode:
┌─────────────────────────────────────┐
│ Primary: Solid accent, sharp edges  │
│ Secondary: Border only, dark bg     │
│ Ghost: Text only, hover underline   │
│ Destructive: Subtle red tint        │
└─────────────────────────────────────┘

Creative Mode:
┌─────────────────────────────────────┐
│ Primary: Muted solid, rounded       │
│ Secondary: Border only, light bg    │
│ Ghost: Text only, gentle hover      │
│ Destructive: Warm desaturated red   │
└─────────────────────────────────────┘
```

### Button Specifications

```css
/* Operator Mode Buttons */
.op-btn-primary {
  background: var(--op-accent-primary);
  color: var(--op-text-inverse);
  border: none;
  border-radius: 2px;
  padding: 8px 16px;
  font-weight: 500;
  letter-spacing: 0.02em;
  transition: background 0.15s ease;
}

.op-btn-primary:hover {
  background: #5aa8ff;
}

.op-btn-secondary {
  background: var(--op-bg-surface);
  color: var(--op-text-primary);
  border: 1px solid var(--op-border-default);
  border-radius: 2px;
  padding: 8px 16px;
}

.op-btn-ghost {
  background: transparent;
  color: var(--op-text-secondary);
  border: none;
  padding: 8px 12px;
}

.op-btn-ghost:hover {
  color: var(--op-text-primary);
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
}

/* Creative Mode Buttons */
.cr-btn-primary {
  background: var(--cr-accent-primary);
  color: white;
  border: none;
  border-radius: 6px;
  padding: 12px 24px;
  font-weight: 500;
  letter-spacing: 0.01em;
  transition: all 0.2s ease;
}

.cr-btn-primary:hover {
  background: #4a6b89;
  transform: translateY(-1px);
}

.cr-btn-secondary {
  background: var(--cr-bg-elevated);
  color: var(--cr-text-primary);
  border: 1px solid var(--cr-border-default);
  border-radius: 6px;
  padding: 12px 24px;
}

.cr-btn-ghost {
  background: transparent;
  color: var(--cr-text-secondary);
  border: none;
  padding: 12px 20px;
}

.cr-btn-ghost:hover {
  background: rgba(0, 0, 0, 0.03);
  color: var(--cr-text-primary);
}
```

### Input Fields

```css
/* Operator Mode */
.op-input {
  background: var(--op-bg-secondary);
  color: var(--op-text-primary);
  border: 1px solid var(--op-border-default);
  border-radius: 2px;
  padding: 8px 12px;
  font-family: 'JetBrains Mono', 'SF Mono', monospace;
  font-size: 13px;
  transition: border-color 0.15s ease;
}

.op-input:focus {
  outline: none;
  border-color: var(--op-accent-primary);
  box-shadow: 0 0 0 2px rgba(74, 158, 255, 0.15);
}

/* Creative Mode */
.cr-input {
  background: var(--cr-bg-elevated);
  color: var(--cr-text-primary);
  border: 1px solid var(--cr-border-default);
  border-radius: 6px;
  padding: 12px 16px;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 15px;
  transition: all 0.2s ease;
}

.cr-input:focus {
  outline: none;
  border-color: var(--cr-accent-primary);
  box-shadow: 0 0 0 3px rgba(91, 124, 153, 0.12);
}
```

---

## 3. Card System

### Card Hierarchy

```
Level 1: Surface Card (Default)
Level 2: Elevated Card (Hover/Focus)
Level 3: Floating Card (Modal/Popover)
Level 4: Critical Card (Alert/Prompt)
```

### Card Specifications

```css
/* Operator Mode Cards */
.op-card {
  background: var(--op-bg-secondary);
  border: 1px solid var(--op-border-subtle);
  border-radius: 4px;
  box-shadow: var(--op-shadow-subtle);
}

.op-card:hover {
  border-color: var(--op-border-default);
  box-shadow: var(--op-shadow-elevated);
}

.op-card-elevated {
  background: var(--op-bg-elevated);
  border: 1px solid var(--op-border-default);
  border-radius: 4px;
  box-shadow: var(--op-shadow-elevated);
}

.op-card-floating {
  background: var(--op-bg-tertiary);
  border: 1px solid var(--op-border-strong);
  border-radius: 4px;
  box-shadow: var(--op-shadow-floating);
}

/* Creative Mode Cards */
.cr-card {
  background: var(--cr-bg-elevated);
  border: 1px solid var(--cr-border-subtle);
  border-radius: 8px;
  box-shadow: var(--cr-shadow-subtle);
}

.cr-card:hover {
  border-color: var(--cr-border-default);
  box-shadow: var(--cr-shadow-elevated);
  transform: translateY(-1px);
}

.cr-card-elevated {
  background: var(--cr-bg-elevated);
  border: 1px solid var(--cr-border-default);
  border-radius: 8px;
  box-shadow: var(--cr-shadow-elevated);
}

.cr-card-floating {
  background: var(--cr-bg-elevated);
  border: 1px solid var(--cr-border-strong);
  border-radius: 12px;
  box-shadow: var(--cr-shadow-floating);
}
```

### Card Internal Spacing

```
Operator Mode:
- Content padding: 16px
- Section gap: 12px
- Header padding: 12px 16px
- Footer padding: 12px 16px

Creative Mode:
- Content padding: 24px
- Section gap: 20px
- Header padding: 20px 24px
- Footer padding: 20px 24px
```

---

## 4. Layout Grid

### Base Grid System

```css
:root {
  --grid-columns: 12;
  --grid-gutter-op: 16px;
  --grid-gutter-cr: 24px;
  --grid-max-width: 1440px;
  --grid-margin-op: 24px;
  --grid-margin-cr: 32px;
}

.container {
  max-width: var(--grid-max-width);
  margin: 0 auto;
  padding: 0 var(--grid-margin-op);
}

.creative-mode .container {
  padding: 0 var(--grid-margin-cr);
}
```

### Grid Breakpoints

```
Name      | Min Width | Container Padding | Gutter
----------|-----------|-------------------|-------
compact   | 0px       | 16px              | 12px
standard  | 640px     | 24px              | 16px
wide      | 1024px    | 24px              | 16px
ultra     | 1440px    | 24px              | 24px
```

### Standard Layouts

```
Sidebar Layout (Operator):
┌───┬──────────────────────────────────────┐
│ S │                                      │
│ i │         Main Content                 │
│ d │                                      │
│ e │                                      │
│   │                                      │
│240│                                      │
│px │                                      │
└───┴──────────────────────────────────────┘

Sidebar Layout (Creative):
┌────┬──────────────────────────────────────┐
│ S  │                                      │
│ i  │         Main Content                 │
│ d  │                                      │
│ e  │                                      │
│    │                                      │
│280 │                                      │
│px  │                                      │
└────┴──────────────────────────────────────┘

Three-Column Layout:
┌────┬────────────────────┬───────────────────┐
│ L  │     Main           │      Right        │
│ e  │     Content        │      Panel        │
│ f  │                    │                   │
│ t  │                    │                   │
│240 │                   │       280px       │
│px  │                    │                   │
└────┴────────────────────┴───────────────────┘
```

---

## 5. Typography System

### Type Scale

```
Scale: 1.250 (Major Third)

Operator Mode (Monospace-optimized):
┌──────────┬───────┬─────┬─────────┬────────────────┐
│ Name     │ Size  │ Hgt │ Weight  │ Line Height    │
├──────────┼───────┼─────┼─────────┼────────────────┤
│ Display  │ 32px  │ 40px│ 600     │ 1.25           │
│ H1       │ 28px  │ 36px│ 600     │ 1.29           │
│ H2       │ 22px  │ 28px│ 600     │ 1.27           │
│ H3       │ 18px  │ 24px│ 600     │ 1.33           │
│ Body L   │ 15px  │ 20px│ 400     │ 1.33           │
│ Body     │ 13px  │ 18px│ 400     │ 1.38           │
│ Body S   │ 11px  │ 15px│ 400     │ 1.36           │
│ Caption  │ 10px  │ 13px│ 400     │ 1.30           │
│ Mono     │ 12px  │ 16px│ 400     │ 1.33           │
└──────────┴───────┴─────┴─────────┴────────────────┘

Creative Mode (Sans-optimized):
┌──────────┬───────┬─────┬─────────┬────────────────┐
│ Name     │ Size  │ Hgt │ Weight  │ Line Height    │
├──────────┼───────┼─────┼─────────┼────────────────┤
│ Display  │ 48px  │ 56px│ 600     │ 1.17           │
│ H1       │ 36px  │ 44px│ 600     │ 1.22           │
│ H2       │ 28px  │ 36px│ 600     │ 1.29           │
│ H3       │ 22px  │ 28px│ 600     │ 1.27           │
│ Body L   │ 17px  │ 24px│ 400     │ 1.41           │
│ Body     │ 15px  │ 20px│ 400     │ 1.33           │
│ Body S   │ 13px  │ 18px│ 400     │ 1.38           │
│ Caption  │ 12px  │ 16px│ 400     │ 1.33           │
└──────────┴───────┴─────┴─────────┴────────────────┘
```

### Font Families

```css
/* Operator Mode */
--op-font-display: 'JetBrains Mono', 'SF Mono', 'Consolas', monospace;
--op-font-body: 'JetBrains Mono', 'SF Mono', 'Consolas', monospace;
--op-font-ui: 'JetBrains Mono', 'SF Mono', 'Consolas', monospace;
--op-font-code: 'JetBrains Mono', 'SF Mono', 'Consolas', monospace;

/* Creative Mode */
--cr-font-display: 'Inter', 'SF Pro Display', system-ui, sans-serif;
--cr-font-body: 'Inter', 'SF Pro Text', system-ui, sans-serif;
--cr-font-ui: 'Inter', 'SF Pro Text', system-ui, sans-serif;
--cr-font-code: 'JetBrains Mono', 'SF Mono', 'Consolas', monospace;
```

### Typography Rules

```
Operator Mode:
- All headings use 600 weight
- Body uses 400 weight only
- Emphasis uses underline, not italic
- Line heights are tight (1.25-1.38)
- Letter-spacing: -0.01em for headings
- No text shadows
- Monospace for everything reinforces "system" feel

Creative Mode:
- Headings use 600 weight
- Body uses 400 weight
- Emphasis uses italic and underline
- Line heights are generous (1.33-1.41)
- Letter-spacing: 0em
- No text shadows
- Sans-serif for readability in extended sessions
```

---

## 6. Spacing System

### Spacing Scale

```css
:root {
  /* Base unit: 4px */
  --space-0: 0;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-7: 32px;
  --space-8: 40px;
  --space-9: 48px;
  --space-10: 64px;
  --space-11: 80px;
  --space-12: 96px;
}
```

### Component Spacing

```
Operator Mode (Compact):

Button padding:         8px 16px
Input padding:          8px 12px
Card padding:           16px
Stack gap (vertical):   12px
Inline gap (horizontal): 8px
Section gap:            24px
Page margin:            24px

Creative Mode (Generous):

Button padding:         12px 24px
Input padding:          12px 16px
Card padding:           24px
Stack gap (vertical):   16px
Inline gap (horizontal): 12px
Section gap:            32px
Page margin:            32px
```

---

## 7. State Colors

### Operator Mode States

```css
/* Success */
--op-state-success-bg: rgba(60, 196, 122, 0.12);
--op-state-success-border: rgba(60, 196, 122, 0.4);
--op-state-success-text: #3cc47a;

/* Warning */
--op-state-warning-bg: rgba(240, 163, 60, 0.12);
--op-state-warning-border: rgba(240, 163, 60, 0.4);
--op-state-warning-text: #f0a33c;

/* Error */
--op-state-error-bg: rgba(255, 92, 92, 0.12);
--op-state-error-border: rgba(255, 92, 92, 0.4);
--op-state-error-text: #ff5c5c;

/* Info */
--op-state-info-bg: rgba(74, 158, 255, 0.12);
--op-state-info-border: rgba(74, 158, 255, 0.4);
--op-state-info-text: #4a9eff;

/* Neutral */
--op-state-neutral-bg: rgba(154, 160, 166, 0.1);
--op-state-neutral-border: rgba(154, 160, 166, 0.3);
--op-state-neutral-text: #9aa0a6;
```

### Creative Mode States

```css
/* Success */
--cr-state-success-bg: rgba(107, 156, 122, 0.15);
--cr-state-success-border: rgba(107, 156, 122, 0.3);
--cr-state-success-text: #5a8a6a;

/* Warning */
--cr-state-warning-bg: rgba(201, 163, 107, 0.15);
--cr-state-warning-border: rgba(201, 163, 107, 0.3);
--cr-state-warning-text: #a68a5a;

/* Error */
--cr-state-error-bg: rgba(201, 107, 107, 0.15);
--cr-state-error-border: rgba(201, 107, 107, 0.3);
--cr-state-error-text: #a65a5a;

/* Info */
--cr-state-info-bg: rgba(107, 140, 181, 0.15);
--cr-state-info-border: rgba(107, 140, 181, 0.3);
--cr-state-info-text: #5a7499;

/* Neutral */
--cr-state-neutral-bg: rgba(154, 154, 154, 0.1);
--cr-state-neutral-border: rgba(154, 154, 154, 0.2);
--cr-state-neutral-text: #7a7a7a;
```

### State Badge Styles

```
Operator Mode:
┌──────────────────────────────────────────┐
│ [ SUCCESS ]  [ WARNING ]  [ ERROR ]     │
│ Pill: 2px radius, 1px border             │
│ Text: 11px, uppercase, 600 weight        │
│ Padding: 4px 8px                         │
└──────────────────────────────────────────┘

Creative Mode:
┌──────────────────────────────────────────┐
│   Success     Warning     Error          │
│ Pill: 12px radius, no border             │
│ Text: 13px, sentence case, 500 weight    │
│ Padding: 6px 12px                        │
└──────────────────────────────────────────┘
```

---

## 8. Interaction Rules

### Hover States

```
Operator Mode:
- Instant: 0ms delay, 150ms duration
- Border color brightens
- Background shifts +5% lightness
- No movement/transform
- Subtle brightness increase

Creative Mode:
- Short: 50ms delay, 200ms duration
- Border color darkens slightly
- Background shifts with subtle gradient
- Gentle lift: translateY(-1px)
- Soft shadow expansion
```

### Focus States

```css
/* Operator Mode Focus */
.op-focus {
  outline: none;
  border-color: var(--op-accent-primary);
  box-shadow: 0 0 0 2px rgba(74, 158, 255, 0.15);
}

/* Creative Mode Focus */
.cr-focus {
  outline: none;
  border-color: var(--cr-accent-primary);
  box-shadow: 0 0 0 3px rgba(91, 124, 153, 0.12);
}
```

### Active States

```
Operator Mode:
- Immediate response
- Background darkens slightly
- Inset shadow: inset 0 2px 4px rgba(0,0,0,0.2)
- No scale change

Creative Mode:
- Slight delay: 50ms
- Background desaturates
- Inset shadow: inset 0 2px 8px rgba(0,0,0,0.08)
- Subtle scale: scale(0.995)
```

### Loading States

```
Operator Mode:
┌────────────────────────────────────────┐
│ ████░░░░░░ Processing...               │
│ - Monospace spinner                    │
│ - Sharp-cornered progress bar          │
│ - Terminal-style loading text          │
└────────────────────────────────────────┘

Creative Mode:
┌────────────────────────────────────────┐
│ ⦿ Processing...                        │
│ - Soft pulse animation                 │
│ - Rounded progress bar                 │
│ - Natural language loading text        │
└────────────────────────────────────────┘
```

---

## 9. Transition Animations

### Mode Switch Transition

```css
/* The mode switch should feel like a system state change */

@keyframes modeSwitchOperator {
  0% {
    filter: brightness(1) saturate(1);
  }
  50% {
    filter: brightness(0.8) saturate(0.5);
  }
  100% {
    filter: brightness(1) saturate(1);
  }
}

@keyframes modeSwitchCreative {
  0% {
    filter: brightness(1) saturate(1);
  }
  50% {
    filter: brightness(1.1) saturate(0.8);
  }
  100% {
    filter: brightness(1) saturate(1);
  }
}

.mode-transition {
  animation: modeSwitchOperator 0.6s cubic-bezier(0.4, 0, 0.2, 1);
}

.creative-mode .mode-transition {
  animation: modeSwitchCreative 0.8s cubic-bezier(0.4, 0, 0.2, 1);
}
```

### Transition Easing Functions

```css
:root {
  /* Operator Mode: Snappy, precise */
  --ease-op-sharp: cubic-bezier(0.2, 0, 0.1, 1);
  --ease-op-default: cubic-bezier(0.3, 0, 0.2, 1);
  --ease-op-gentle: cubic-bezier(0.4, 0, 0.3, 1);

  /* Creative Mode: Smooth, flowing */
  --ease-cr-sharp: cubic-bezier(0.3, 0, 0.2, 1);
  --ease-cr-default: cubic-bezier(0.4, 0, 0.2, 1);
  --ease-cr-gentle: cubic-bezier(0.5, 0, 0.3, 1);
}
```

### Transition Durations

```
Operator Mode (Fast):
- Color: 150ms
- Border: 150ms
- Shadow: 200ms
- Transform: 200ms
- Layout: 300ms

Creative Mode (Smooth):
- Color: 200ms
- Border: 200ms
- Shadow: 300ms
- Transform: 300ms
- Layout: 400ms
```

### Component Transitions

```css
/* Operator Mode - Efficient */
.op-component {
  transition-property: background-color, border-color, box-shadow;
  transition-duration: 150ms;
  transition-timing-function: var(--ease-op-default);
}

/* Creative Mode - Smooth */
.cr-component {
  transition-property: background-color, border-color, box-shadow, transform;
  transition-duration: 200ms;
  transition-timing-function: var(--ease-cr-default);
}
```

---

## 10. Theme Architecture

### CSS Variable Structure

```css
/* Base Layer - Mode Variables */
[data-mode="operator"] {
  /* Colors */
  --bg-primary: var(--op-bg-primary);
  --bg-secondary: var(--op-bg-secondary);
  --text-primary: var(--op-text-primary);
  --text-secondary: var(--op-text-secondary);
  --accent-primary: var(--op-accent-primary);

  /* Spacing */
  --spacing-unit: 4px;
  --component-padding: var(--space-4);
  --card-padding: var(--space-4);

  /* Typography */
  --font-display: var(--op-font-display);
  --font-body: var(--op-font-body);
  --font-ui: var(--op-font-ui);

  /* Border */
  --radius-sm: 2px;
  --radius-md: 4px;
  --border-width: 1px;

  /* Animation */
  --ease-default: var(--ease-op-default);
  --duration-fast: 150ms;
  --duration-default: 200ms;
}

[data-mode="creative"] {
  /* Colors */
  --bg-primary: var(--cr-bg-primary);
  --bg-secondary: var(--cr-bg-secondary);
  --text-primary: var(--cr-text-primary);
  --text-secondary: var(--cr-text-secondary);
  --accent-primary: var(--cr-accent-primary);

  /* Spacing */
  --spacing-unit: 4px;
  --component-padding: var(--space-5);
  --card-padding: var(--space-6);

  /* Typography */
  --font-display: var(--cr-font-display);
  --font-body: var(--cr-font-body);
  --font-ui: var(--cr-font-ui);

  /* Border */
  --radius-sm: 4px;
  --radius-md: 8px;
  --border-width: 1px;

  /* Animation */
  --ease-default: var(--ease-cr-default);
  --duration-fast: 200ms;
  --duration-default: 300ms;
}
```

### Component Implementation Pattern

```css
/* Component using theme variables */
.card {
  background: var(--bg-secondary);
  color: var(--text-primary);
  border: var(--border-width) solid var(--border-default);
  border-radius: var(--radius-md);
  padding: var(--card-padding);
  transition: all var(--duration-default) var(--ease-default);
}

.card:hover {
  border-color: var(--border-strong);
  box-shadow: var(--shadow-elevated);
}
```

### JavaScript Mode Switcher

```javascript
class ModeManager {
  constructor() {
    this.currentMode = localStorage.getItem('ui-mode') || 'operator';
    this.applyMode(this.currentMode);
  }

  setMode(mode) {
    if (mode === this.currentMode) return;

    // Start transition
    document.body.classList.add('mode-transition');

    // Apply new mode after brief delay
    setTimeout(() => {
      this.applyMode(mode);
      this.currentMode = mode;
      localStorage.setItem('ui-mode', mode);
    }, 50);

    // Remove transition class
    setTimeout(() => {
      document.body.classList.remove('mode-transition');
    }, 800);
  }

  applyMode(mode) {
    document.documentElement.setAttribute('data-mode', mode);
    document.body.classList.toggle('operator-mode', mode === 'operator');
    document.body.classList.toggle('creative-mode', mode === 'creative');
  }

  toggle() {
    this.setMode(this.currentMode === 'operator' ? 'creative' : 'operator');
  }
}

const modeManager = new ModeManager();
```

---

## 11. Mode Switcher Component

### Visual Design

```
Operator Mode Switcher:
┌─────────────────────────────────────────────────┐
│ MODE: [ OPERATOR ]  CREATIVE                    │
│                                                   │
│ - Minimal pill toggle                            │
│ - 2px border radius                              │
│ - Active: solid fill                             │
│ - Inactive: border only                          │
└─────────────────────────────────────────────────┘

Creative Mode Switcher:
┌─────────────────────────────────────────────────┐
│   Mode      │                                    │
│  Operator  │ Creative                            │
│                                                   │
│ - Segmented control                              │
│ - 8px border radius                               │
│ - Active: subtle background                      │
│ - Smooth slide animation                         │
└─────────────────────────────────────────────────┘
```

### Keyboard Shortcut

```
Default: Ctrl/Cmd + Shift + M

Visual Feedback:
- Mode indicator shows briefly in center of screen
- Subtle flash animation
- No modal or interruption
```

---

## 12. Additional Design Notes

### Micro-interactions

```
Operator Mode:
- Click: Immediate, minimal feedback
- Success: Simple border flash
- Error: Subtle red border pulse
- No celebration animations
- No particle effects
- No bounce/spring physics

Creative Mode:
- Click: Slight delay, smooth feedback
- Success: Gentle checkmark fade-in
- Error: Warm red glow
- Subtle celebration on completion
- Soft spring physics on major actions
```

### Scrollbar Styling

```css
/* Operator Mode Scrollbar */
.operator-mode ::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.operator-mode ::-webkit-scrollbar-track {
  background: var(--op-bg-secondary);
}

.operator-mode ::-webkit-scrollbar-thumb {
  background: var(--op-bg-surface);
  border: 1px solid var(--op-border-default);
}

.operator-mode ::-webkit-scrollbar-thumb:hover {
  background: var(--op-text-tertiary);
}

/* Creative Mode Scrollbar */
.creative-mode ::-webkit-scrollbar {
  width: 12px;
  height: 12px;
}

.creative-mode ::-webkit-scrollbar-track {
  background: transparent;
}

.creative-mode ::-webkit-scrollbar-thumb {
  background: var(--cr-border-default);
  border-radius: 6px;
  border: 2px solid transparent;
  background-clip: padding-box;
}

.creative-mode ::-webkit-scrollbar-thumb:hover {
  background: var(--cr-text-tertiary);
}
```

### Code/Command Blocks

```
Operator Mode:
- Always monospace
- Darker background: var(--op-bg-primary)
- Accent border-left: 3px solid var(--op-accent-primary)
- Line numbers: optional, dimmed
- No syntax highlighting (or minimal)

Creative Mode:
- Monospace for code
- Warm off-white background
- Subtle top and bottom border
- Line numbers: optional
- Gentle syntax highlighting
```

---

## Implementation Checklist

- [ ] Define all CSS variables in `:root` and mode selectors
- [ ] Create base component classes (button, input, card)
- [ ] Implement typography scale
- [ ] Build spacing scale utilities
- [ ] Create mode switcher component
- [ ] Add transition animations
- [ ] Implement state classes (success, warning, error)
- [ ] Style scrollbars for both modes
- [ ] Create mode-aware JavaScript utilities
- [ ] Add keyboard shortcut for mode toggle
- [ ] Test accessibility in both modes
- [ ] Verify focus indicators in both modes
- [ ] Document mode-specific patterns

---

## Design Principles Summary

1. **Operator Mode** = Precision, control, efficiency. A tool for doing.
2. **Creative Mode** = Flow, exploration, comfort. A space for thinking.
3. **No bloat** = Every element serves a purpose.
4. **System first** = It should feel like an OS, not an app.
5. **Respect attention** = Visual hierarchy guides, never competes.
