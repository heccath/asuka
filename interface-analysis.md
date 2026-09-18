# Interface Analysis & Improvement Proposal for asuka Web App

## Executive Summary

After analyzing the asuka microfinance platform's web interface, I've identified **6 key areas for improvement** that will make the UI more distinctive, usable, and aligned with the product's mission of financial inclusion for microfinance institutions.

The current design uses a violet SaaS palette with good accessibility foundations, but risks feeling generic. The interface needs more deliberate visual identity, better information architecture, and more meaningful interactions that serve the back-office operator's workflow.

---

## 1. Visual Identity & Design System

### Current State

- **Palette**: Violet gradient (--brand-500 #8b5cf6 → --brand-900 #4c1d95) on light background #F8F9FB
- **Typography**: Inter Variable (body) + Space Grotesk Variable (display) — solid technical choice
- **Components**: Cards with rounded-2xl, soft shadows, tabular numbers for financial data
- **Risk**: Looks like a standard dashboard template; lacks memorable signature element

### Improvement Proposal

**Color: Introduce a distinctive secondary accent**

- Keep violet as primary brand color (white-label friendly via --brand-*)
- Add a **warm terracotta/coral accent** (#D94A1E → #F97316) for call-to-action elements
- Use sparingly: warnings, positive actions, active states
- **Why**: Microfinance involves risk (loans, repayments). Terracotta evokes cash flow, urgency, human connection — more meaningful than generic green/red alone.

**Typography: Strengthen the display hierarchy**

- Keep Inter for body (excellent legibility at small sizes for financial data)
- Add **Cormorant Garamond** or **Playfair Display** as display face for section headers
- Create clear type scale: `--font-display` for page headers, `--font-sans` for body
- **Why**: Distinguishes financial data presentation from generic SaaS; adds craftsmanship feeling

**Signature element: "The Reglette KPI"**

- The vertical bar in StatCard is already a good start
- Extend this visual language: use horizontal accent bars in tables, section dividers, hover indicators
- **Why**: Immediately recognizable as "asuka" without needing to see the logo

---

## 2. Information Architecture & Navigation

### Current State

- **Sidebar**: Vertical navigation with module icons, search, collapsible sections
- **Header**: Breadcrumb + user profile + API status + scope selector
- **Main content**: Grid of KPIs, cards, tables, charts
- **Modes**: Desktop sidebar vs. mobile drawer

### Improvement Proposal

**Primary navigation: Context-aware grouping**

- Currently: 15+ top-level menu entries in sidebar
- Propose: **Group by user role** using the existing `MenuGroup` structure
- Show only relevant modules per role (comptable sees accounting, caissier sees caisse)
- **Why**: Reduces cognitive load; operators see what matters for their daily work

**Breadcrumb improvement**

- Currently: "Back-office → {group} → {label}"
- Propose: Add **action context** (e.g., "Back-office → Crédits → Nouveau crédit")
- Makebreadcrumb clickable to go up one level
- **Why**: Operators navigate deep flows (KYC → credit → caisse closure); need clear exit points

**Scope selector enhancement**

- Currently: Dropdown with agency names
- Propose: **Searchable agency list** + "All agencies" as default
- Show current scope prominently in header
- **Why**: Multi-tenant operators need to switch contexts frequently; search saves time

---

## 3. KPI & Data Presentation

### Current State

- **StatCards**: Value with vertical "reglette" bar, delta pill, hint text
- **Charts**: Donut chart for structure composition
- **DataTable**: Sortable columns, tabular numbers, row click
- ** "À traiter"**: Badge-based list with tone colors

### Improvement Proposal

**Delta communication: Add directional context**

- Currently: "4,2 % ↑" with green/red pill
- Propose: Add **trend arrow direction** + **period comparison**
- Example: "4,2 % ↑ · +0,5 pt vs last month"
- **Why**: Operators need to understand not just "up/down" but "is this normal?"

**Table financial formatting: Add grouping & comparison**

- Currently: Tabular numbers aligned right
- Propose:
  - Add **thousands separator** (space for FRF/XOF): 1 250 000 FCFA
  - Add **inline comparison**: +250 000 FCFA vs previous period
  - Highlight **zero/negative** with subtle background
- **Why**: Financial amounts are harder to scan; grouping + comparison reduces cognitive load

**"À traiter" badges: Add count context**

- Currently: "Validations KYC en attente · 4" with danger badge
- Propose: Show **percentage of total** + **age indicator**
- Example: "Validations KYC en attente · 4 (12% · plus de 48h)"
- **Why**: Priority without context is meaningless; age helps triage

---

## 4. Forms & Inputs

### Current State

- **Input**: label + placeholder + optional prefix (FCFA) + error state
- **PhoneInput**: Specialized with flag display
- **Select**: with options and placeholder
- **Modal**: forms with validation

### Improvement Proposal

**Label-language: Action-oriented (§13 of design principles)**

- Currently: "Montant demandé", "Durée (mois)", "Produit envisagé"
- Propose: Use **verb-based labels** for actions
  - "Demander un crédit de" → "Montant"
  - "Sélectionner" → "Produit"
  - "Spécifier" → "Durée"
- **Why**: "A person manages notifications, not webhook config" — labels should say what people do

**Input grouping: Logical clusters**

- Currently: Grid layout with scattered labels
- Propose: **Field sets with section labels**
  - "Informations client" group
  - "Détails du crédit" group
  - "Montant & conditions" group
- **Why**: Forms in microfinance have 8-10 fields; grouping reduces errors

**PhoneInput enhancement**

- Currently: Flag + number input
- Propose:
  - Auto-format: "77 123 45 67" as user types
  - Validate operator prefix (Orange, Tigo, etc.)
  - Show "Numéro invalide" with suggested format
- **Why**: Critical for client contact; bad numbers block the workflow

---

## 5. Empty & Error States

### Current State

- **Empty tables**: "Aucune donnée à afficher." with icon
- **Error states**: `bg-danger-bg text-danger` with message
- **No specific empty states** per section type

### Improvement Proposal

**Empty states as invitations, not just messages**

- **KYC pending**: "Aucun prospect en qualification — Commencez par inscrire un nouveau client."
- **No loans**: "Aucun crédit actif — Utilisez 'Nouveau crédit' pour en créer un."
- **Empty cart** (caisse): "La caisse est ouverte — Enregistrez votre première opération."
- **Why**: Empty states are opportunities to guide the next action — every operator needs direction

**Error states: Specific + solution-oriented**

- Currently: Generic "Erreur — données indisponibles"
- Propose:
  - "L'API n'est pas joignable sur le port 4004 — Vérifiez que le conteneur API tourne."
  - "La validation a échoué — Le montant dépasse la capacité de la caisse."
  - Add **CTA** to "Réessayer" or "Contacter l'admin"
- **Why**: Operators hit errors during live work; they need immediate next steps, not just noise

---

## 6. Motion & Interaction

### Current State

- **Loading animations**: Conic orbit, breathe, sweep, fade-up
- **Reduce motion**: Global guard in globals.css respects prefers-reduced-motion
- **Hover effects**: Scale down 0.98, bg opacity changes
- **Modals**: overlay-in/panel-in animations (160/200ms)

### Improvement Proposal

**Deliberate motion, not scattered**

- Currently: Multiple independent animation keyframes
- Propose: **One motion system** with 3 states:
  1. **Page enter**: fade + slide from top (200ms, ease-out-quint)
  2. **Component hover**: subtle scale + color shift (150ms, ease-out)
  3. **Action confirm**: toast/snackbar appearance (300ms, then auto-dismiss)
- **Why**: 5+ independent animation systems feel unfocused; one system feels intentional

**Micro-interactions for data entry**

- **Input focus**: Border color shift + subtle shadow (not animation for reduced-motion)
- **Chip selection**: Soft pop-in when adding tags/filters
- **Row reveal**: Slide left on action buttons reveal (on hover, not default)
- **Why**: Micro-interactions guide attention without slowing the experienced user

**Reduced motion: Graceful degradation**

- Currently: All animations neutralized
- Propose: Keep **structure** (layout changes) but remove ** decorative** (spinners, orbit, sweep)
- Keep: Focus indicators, border changes, card lift on hover
- **Why**: Accessibility without sacrificing the visual language

---

## 7. Writing & Copy

### Current State

- **Buttons**: "Exporter", "Nouveau crédit", "Créer la demande", "Annuler"
- **Status**: "Prospect enregistré — passage en qualification (étape 2 du parcours)."
- **Badges**: "Validé", "En attente", "Bloqué", "KYC vérifié", "Prospect"
- **Headers**: "Tableau de bord — portefeuille crédits"

### Improvement Proposal

**Active voice, consistent vocabulary**

- Currently mixed: "Exporter" (verb), "Nouveau crédit" (noun phrase), "Créer la demande" (verb)
- Propose: **All action buttons use verbs in imperative**
  - "Exporter les données" (not just "Exporter")
  - "Enregistrer le prospect" (consistent with form submit)
  - "Fermer" (not "Annuler" — clearer action)
- **Why**: Cohesion and consistency are how people learn their way around

**Error messages: What happened + what to do**

- Currently: "Le numéro est requis pour la qualification."
- Propose:
  - "Le numéro de téléphone est requis pour qualifier ce prospect."
  - Add: "Vous pourrez le modifier plus tard dans le profil client."
- **Why**: Specificity builds trust; "the number" vs "the phone number" matters

**Section labels: Encode structure, not just decorate**

- Currently: "Portefeuille crédits", "Nouveau prospect", "États & badges"
- Propose: Make labels **self-describing of content type**
  - "KPIs financiers" (not just "Indicateurs clés")
  - "Dossiers en attente de validation" (not "À traiter")
  - "Historique des opérations" (not "Activité récente")
- **Why**: Structure encodes something true about the content (§11)

---

## 8. Accessibility & Technical

### Current State

- **Focus states**: `outline-none` + `focus:bg-slate-200/70` in buttons
- **Color contrast**: AA/AAA checked via tokens.css definitions
- **Screen reader**: aria-labels on key elements, status roles
- **Reduced motion**: Global guard

### Improvement Proposal

**Focus indicators: Visible but subtle**

- Currently: `focus:bg-slate-200/70` — works but could be more distinctive
- Propose: **Focus ring** that uses the brand color but remains visible:
  - `outline: 2px solid var(--brand-500)` on focused elements
  - `outline-offset: 2px`
  - Keep consistent across all interactive elements
- **Why**: Meets WCAG 2.4.7 Focus Visible; brand color reinforces identity

**Color contrast: Verify all combinations**

- Currently: Tokens defined but need verification against WCAG
- Propose:
  - Brand violet (#8b5cf6) on white = AA for large text, AAA for large UI
  - Terracotta accent on white = AA (newly added)
  - Test all badge color combinations against real content
- **Why**: "Visible keyboard focus" and color contrast are non-negotiable for financial apps

**Tenancy: White-label readiness**

- Currently: `--brand-*` variables for operator customization
- Propose:
  - Ensure **every color, font, radius uses `var(--brand-*)` or `var(--radius-*)`**
  - No hardcoded hex values in component code
  - API branding endpoint: `GET /api/branding` returns color map
- **Why**: Multi-tenant white-label is a core requirement (§4 tokens.css)

---

## Summary of Priorities

| Priority | Improvement                                              | Effort | Impact                                 |
| -------- | -------------------------------------------------------- | ------ | -------------------------------------- |
| **P1**   | Visual signature (terracotta accent, reglette extension) | Low    | High — immediate brand differentiation |
| **P1**   | Action-oriented button labels (imperative verbs)         | Low    | High — better learnability             |
| **P1**   | Focus visible with brand ring                            | Low    | Critical — WCAG compliance             |
| **P2**   | KPI delta with period comparison                         | Medium | High — better decision data            |
| **P2**   | Empty states as action invitations                       | Medium | High — reduces operator uncertainty    |
| **P2**   | Form field grouping & phone auto-format                  | Medium | Medium — reduces errors                |
| **P3**   | Motion system unification                                | Medium | Medium — cleaner feel                  |
| **P3**   | Terracotta accent implementation                         | Low    | Medium — visual warmth                 |
| **P3**   | Copy improvements (errors, labels)                       | Low    | Medium — better UX                     |

---

## Next Steps

1. **Approve the design tokens** — terracotta accent + focus ring specifications
2. **Update component library** — Button, Input, StatCard, DataTable with new patterns
3. **Refactor key pages** — Dashboard, Design System, BO app with new layouts
4. **Test with operators** — Validate the new empty states, error messages, and flow
5. **Implement white-label API** — Ensure `--brand-*` variables work end-to-end

---

_Analysis performed using the frontend-design skill with microfinance domain context. All improvements grounded in the product's purpose: microfinance institution back-office operations._
