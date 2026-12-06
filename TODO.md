# TODO

Open work for the TechtangoRJS app (server + client). Last updated 2026-12-05.

Items are grouped by priority. Paths are relative to the repository root.

---

## 1. TODO markers in the code

Only six `TODO` / `FIXME` / `HACK` markers exist in source (excluding `node_modules`, generated models and backups).

| Where | What it says | What is actually needed |
|---|---|---|
| [server/routes/assignments.js:10](server/routes/assignments.js#L10) | `replace with your tasks query` | `GET /api/inbox` always returns `[]`. It is only a fallback for [WorkflowAssignments.jsx:229](client/src/pages/businessautomation/workflows/WorkflowAssignments.jsx#L229) when `/api/workflows/assignments/inbox` fails. Either remove it or back it with `workflow_tasks`. The same applies to `/api/outbox`. |
| [server/routes/assignments.js:48](server/routes/assignments.js#L48) | `insert into your instances/tasks tables` | `POST /api/workflows/start/:id` here returns a **random fake instance id**. It is currently shadowed by the real handler in `server/routes/workflows.js` (mounted first), so it never runs. Delete it, together with the duplicate `/workflows/initiable`, so it cannot become live by accident. |
| [server/physicalrecords/service.js:186](server/physicalrecords/service.js#L186) | `replace with DB. Returning demo rows…` | Inside a commented-out block. Delete the block. |
| [client/src/pages/businessautomation/experiencebuilder/ExperienceBuilderV2.jsx:2749](client/src/pages/businessautomation/experiencebuilder/ExperienceBuilderV2.jsx#L2749) | `alert("TODO: Manage access")` | The **Manage access** menu item in Experience Builder V2 does nothing. Build it or hide the menu item. |
| [client/src/components/LoginForm.js:16](client/src/components/LoginForm.js#L16) | `replace with your real login call` | The file is not imported anywhere (the real login is `pages/login/Login.jsx`). Delete it. |
| [client/src/pages/home/Home.js:423](client/src/pages/home/Home.js#L423) | `TODO CARDS` | A section heading for the "to-do" cards, not unfinished work. No action. |

---

## 2. Follow-ups from the security and completeness fixes

### High

- [ ] **Rotate the database password.** Until this change, the server printed it (base64) in its startup log, so any saved log, terminal history or log service holds it.
- [ ] **Rotate `JWT_SECRET` if logs or `.env` were ever shared.** Login request bodies, including passwords, were also logged until this change; check log retention.
- [ ] **Tag legacy RMS rows with a tenant.** Requests (21), assignments (40) and RMS team (9) rows have no `tenant_id`. Non-admin users currently see these untagged rows across tenants. The Data Management page (`/rmsadmin/data`) shows the live counts.
- [ ] **The login token has no role.** `tenantContext` therefore always sets `req.isAdmin = false`, so the Postgres RLS admin bypass in `server/security/tenant_rls.sql` never applies. Admin-only routes now use `server/middleware/requireAdmin.js`, which reads `users.role` from the database. Decide whether to add `role` to the JWT (then re-check it on role change) or switch `tenantContext` to the same database lookup.
- [ ] **The WebSocket server accepts anyone.** [server/server.js](server/server.js) section 12 has no auth and logs every message. It only says hello today; add token verification before it carries real data.

### Medium

- [ ] **`user_tenants` table is missing.** `verifyToken` logs `tenant lookup failed: relation "user_tenants" does not exist` for users without `tenant_id`. Create the table or remove that fallback query in `server/middleware/authMiddleware.js`.
- [ ] **Activation links sent before 2026-12-05 no longer work.** Activation tokens now carry `purpose: 'activation'` so they cannot be used as login sessions. Affected users can register again or be activated by an admin.
- [ ] **Database Settings saves apply after a restart.** The page writes `server/config/dbconfig.json`; values in `server/.env` still take precedence (the save message names any such keys). A hot-swap of the shared pool would need every route to stop holding its own `require('../db')` reference.
- [ ] **Email-as-PDF has no screen yet.** `/api/email_pdf/send` is now mounted (logged-in users, max 10 recipients, 20 sends per hour, no network access while rendering). Only `client/src/pages/reusable_modules/email_pdf` calls it, and nothing uses that module.
- [ ] **Roles are coarse.** `users.role` accepts `admin`, `tenant_admin`, `manager`, `user`. Only `admin` and `tenant_admin` grant anything today, and both are treated as full admins by `requireAdmin`. Scope `tenant_admin` to its own tenant before handing it out.
- [ ] **No RMS user without admin rights has an RMS subscription**, so non-admin scoping in `/api/rmsadmin/*` is untested against real data. Add such a user to the test database and extend `server/tests/api-auth.test.js`.
- [ ] **Billing shows list prices only.** `/rmsadmin/billing` sums `modules.price` for active subscriptions. There is no invoice, payment or currency data in the database.
- [ ] **`request_close_date` is stored as text** in `rm_request`, and every row has it empty, so the turnaround report is empty. Migrate it to `timestamp` and set it when a request closes.
- [ ] **`/verify-otp` and `/form/:id` are marked `protected: false`** in `client/src/config/modulesConfig.js` but sit behind the login layout in `App.js`. Both call APIs that need a login, so this is consistent; remove the misleading flag or document it.
- [ ] **CI runs Node 18**, which is end-of-life; the project is developed on Node 24. Update `.github/workflows/ci.yml`.

### Low

- [ ] The rate limiter skips many prefixes (`/db`, `/formdata`, `/crudpages`, …) in [server/server.js](server/server.js) section 9. Review whether each still needs to.
- [ ] `/api/table` is served by two routers (`tableRows` for `/rows/*`, `table.js` for the rest). It works, but one router per path would be clearer.
- [ ] `GET /api/tables/data/:table` returns up to 500 rows of any non-admin table to any logged-in user. Consider an allow-list of tables per module.
- [ ] The "Requests per month" report covers 12 months; the newest request is from December 2025, so the chart is empty today.

---

## 3. Unused and legacy files

None of these are imported by the running app. Delete them after a quick check.

- `client/src/App copy.js`
- `client/src/data-oldMenu.js`
- `client/src/data.js` and `client/src/components/menu/Menu.js` (only used by the unrouted BPM page `client/src/pages/bpm/Bpm.js`)
- `client/src/components/LoginForm.js`
- `client/src/components/xxLayout.js`, `client/src/components/chartBox/xChartrender.js`
- `client/src/pages/home/xHome.js`
- `client/src/pages/businessautomation/sbforms/xxFormViewsTab.js`
- `client/src/pages/businessautomation/experiencebuilder/xxAIexperiencebuilderPage.jsx`
- `client/src/pages/businessautomation/experiencebuilder/aiexperiencebuilder/xxCompiledHtmlRenderer.jsx`, `xxHtmlPreviewRenderer.jsx`
- `client/src/pages/admin/tenant/`, `client/src/pages/admin/subtenant/`, `client/src/pages/admin/subtenants/` (two copies of the same pages), `client/src/pages/rmsrequest/`. Replaced by `client/src/pages/rm/admin/`.
- `client/src/pages/dashboardmain/Dashboardmain.js` (`/dashboard`): a placeholder grid of empty chart boxes. The RMS dashboard is now `/rmsadmin/dashboard`; decide what `/dashboard` should show.
- `server/routes/uicreator.js`, `server/routes/seq-demo.js`: never mounted.
- `server/routes/workflows.sequelize.js` (`/api/wfseq`) and `server/routes/seq.js` (`/api/seq`): demo routes; Sequelize is disabled (`USE_SEQUELIZE=false`).

---

## 4. Commented-out code

About **15,000 lines** of commented-out code across 453 source files. It is safe to delete (git keeps the history) but should be done file by file with a quick test of each screen. Largest first:

| File | Commented lines | Total lines |
|---|---:|---:|
| `client/src/pages/businessautomation/components/BAAssignments.jsx` | 2,819 | 8,127 |
| `client/src/pages/businessautomation/UiCreator.js` | 974 | 2,336 |
| `client/src/pages/businessautomation/ViewFormModal.js` | 924 | 1,468 |
| `client/src/pages/ChowkidarDashboard.jsx` | 768 | 1,478 |
| `client/src/pages/businessautomation/TableCreator.js` | 753 | 1,632 |
| `client/src/pages/businessautomation/ChartBuilder.js` | 510 | 1,170 |
| `client/src/pages/businessautomation/workflows/CreateWorkflowModal.js` | 472 | 870 |
| `client/src/pages/businessautomation/workflows/WorkflowDesigner.jsx` | 446 | 1,055 |
| `server/physicalrecords/rmconfig/service.js` | 334 | 716 |
| `client/src/pages/rm/config/ConfigModal.jsx` | 302 | 581 |
| `server/middleware/authMiddleware.js` | 285 | 531 |
| `client/src/pages/businessautomation/ExperimentModal.js` | 258 | 666 |
| `client/src/components/AdminFormModal.js` | 217 | 655 |
| `server/physicalrecords/service.js` | 206 | 399 |
| `client/src/components/AdminFormBuilder.js` | 197 | 451 |
| `server/helpers/triggerEmailOnStatusChange.js` | 175 | 312 |
| `server/routes/subscription.js` | 161 | 434 |

Already cleaned: the commented-out blocks in `server/server.js`, `server/routes/tableRows.js` and `client/src/pages/rm/components/RMListPage.jsx`.

---

## 5. Layout: AppShell and Classic

Signed-in pages can use either chrome. **AppShell** (new, the default) lives in `client/src/shell/`. **Classic** (the original Navbar and Footer) is unchanged in `client/src/components/Layout.js`.

- **Switching:** use the Layout section of the Settings (gear) menu in either layout. The choice is saved per browser in `localStorage["augmis.layoutMode"]`.
- **In a link:** add `?layout=classic` or `?layout=shell`.
- **Default for everyone:** set `REACT_APP_DEFAULT_LAYOUT=classic` in `client/.env` and rebuild.
- **Pages with fixed panels:** pages that pin panels with `position: fixed` read `--app-top-offset` and `--app-side-offset`. Only the AppShell sets these; Classic leaves them unset, so those pages fall back to their original 64 / 66 / 232 px.
- **RMS menu:** `RmsMenu` and `physicalrecords/LeftMenu` render nothing in AppShell. The shell draws the same links from `datarms.js` as a row under the module tabs (`shell/ModuleNav.jsx`), so RMS pages use the full width.
- **Page styles in AppShell** (AUGMIS console look), from the shared parts in `shell/ui.jsx`:
  - **Home** renders `pages/home/HomeShellView.jsx`: a KPI strip, and Marketplace-style application and favourite cards.
  - **Workflow Assignments, Forms and RMS home** have shell views in the same files (`BAAssignments.jsx`, `ListFormViews.js`, `pages/rm/Rms.js`).
  - **Manage applications** (Home) opens `pages/home/ModuleModalShell.jsx` in shell mode: search, All/Subscribed/Available filter, errors shown in the dialog, and a confirm step before cancelling. Home refetches its modules after a change. Classic still uses `ModuleModal.js`.
  - **Themes (shell only):** Settings ⚙ → Theme → Vibrant (default; soft gradients, coloured icon tiles, accent-edged cards) or Standard (flat console look). Vibrant lives entirely in `shell/vibrant.css`, scoped to `html[data-shell-skin="vibrant"]`; `shell/skin.js` stores the choice (`augmis.shellSkin`, `?skin=`, `REACT_APP_DEFAULT_SKIN`) and gives each module/page a fixed accent colour.
  - **Navy theme:** a quiet look modelled on the EPD dashboard (Segoe UI, one navy family, plain cards, outlined card buttons, wider page margins). Styles in `shell/navy.css`; fonts and primary colour in `shell/navyTheme.js`, nested by AppShell. Pick it in Settings → Theme or with `?skin=navy`.
  - **Display settings** (Administration → Settings → Display Settings, `pages/admin/DisplaySettings.jsx`): admins choose which top-menu items the tenant sees (Home, Assignments, Forms, Business Automation, RMS; Administration is always shown). Applies to both layouts. Stored per tenant in `tenant_display_settings` (created on first use by `server/routes/displaySettings.js`, `/api/display-settings`: GET any user, PUT admin). Hiding only removes the menu item; routes and subscription checks are unchanged.
  - **The 12 pages built on `components/ModuleTileGrid.jsx`** have a light page header in place of the dark banner, a full-width search box, and catalogue tiles.
  - **Cards in the shell workspace** get 2px corners.
  - **Classic renders all of these as before.**

- [ ] Move pages to `shell/PageHeader.jsx`, page by page. Today each page keeps its own heading styles (for example, the orange RMS titles).
- [ ] The AppShell has no global search or notifications. In Classic, search goes to `/search`, which has no route, and the bell does nothing. Add them to the shell once both exist.
- [ ] Business Automation has no side menu in the AppShell; its landing page lists the tools. Decide whether to add a ModuleNav section for it in `shell/navigation.js`.
- [ ] The tenant is shown read-only. Switching tenants needs a server endpoint that issues a token for the chosen tenant.
- [ ] Once Classic is no longer needed, delete `components/navbar/`, `components/footer/`, `components/rmsMenu/` and `physicalrecords/LeftMenu.jsx`, and their uses in the RMS pages.

## 6. Tests

Tests exist now; extend them as features change.

- **Server:** `cd server && npm test` (Node's built-in runner, no extra packages). `tests/tableGuard.test.js` (unit) and `tests/api-auth.test.js` (boots the app on a free port). Database-backed checks skip when Postgres is unreachable, as in CI. No test writes to the database.
- **Client:** `cd client && npm run test:ci` (Jest via react-scripts). Covers the token attachment, the not-found page and the RMS admin chart parts.
- **CI:** `.github/workflows/ci.yml` now fails the build when either test suite fails (previously `|| echo "No tests found"` hid failures).
- [ ] Next: tests for the workflow task flow (start → complete → next form) against a seeded test database, and for each `/api/rmsadmin/*` endpoint as a non-admin.
