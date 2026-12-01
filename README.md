# HeavyCare – Heavy Vehicle Workshop & Maintenance Management

A browser-based workshop system for trucks, buses, lorries and trailers.

**Stack:** HTML5 · CSS3 · Bootstrap 5 · Vanilla JavaScript · LocalStorage · Chart.js · Lucide Icons
**Constraints:** no database, no backend, no ML, no hardware integration.

---

## Quick start

1. Open `index.html` in a modern browser, or serve the folder:
   ```bash
   npm start            # serves http://localhost:5173
   ```
2. Sign in with the demo account **admin / admin123**.
3. Demo records are loaded on first run (vehicles, customers, mechanics, parts, job cards, complaints, PM schedules).

The CDN libraries (Bootstrap, Lucide, Chart.js) need internet access on first load.

## Modules

| Area | Module | What it does |
|---|---|---|
| Overview | Dashboard | KPIs, job-card and complaint charts, maintenance and stock alerts |
| Fleet | Vehicles | CRUD, unique registration number, odometer can only increase |
| Fleet | Customers | CRUD, phone/email/GSTIN validation, Waze link per customer |
| Fleet | Complaints | Report complaints; **Create job card** converts a complaint into a job |
| Fleet | Inspections | 6-point checklist; any defect fails the inspection and updates odometer |
| Workshop | Job cards | CRUD; detail page for parts issue, labour, status, timeline |
| Workshop | Repair tracking | Progress per job, ageing flag (> 7 days), inline status updates |
| Workshop | Mechanics | CRUD, skills, availability, open job count |
| Maintenance | Preventive maintenance | Km and/or day intervals, Overdue / Due Soon status, *Mark as serviced* |
| Maintenance | Service history | EAM-style history per vehicle: jobs, inspections, complaints, PM services |
| Inventory | Spare parts | Stock master, reorder level, stock in / out movements (SAP MM concept) |
| Inventory | MRP | Net requirement vs stock for open job cards, shortage, order quantity, planned order date |
| Finance | Billing | Invoices from completed jobs; labour + parts, discount, GST, paid status, print |
| Finance | Reports | Job register, billing, stock, MRP, stock ledger, complaints, PM schedule – filter, CSV, print |
| Tools | Waze navigation | Deep links to any address, coordinates or saved customer/workshop location |
| Tools | Settings | Workshop profile, GST and labour rate, account, JSON backup/restore, reset |

## Business rules

- **Job card lifecycle:** Created → In Progress ⇄ Waiting Parts → Completed → Delivered. Completed jobs are locked.
- **Stock issue:** stock is consumed once, when a job is marked *Completed*. Completion is blocked if any part is short, and the shortage is listed.
- **Invoice:** labour (hours × rate) + parts (qty × unit price) = subtotal; − discount = taxable value; + GST on taxable value = total.
- **MRP:** `projected = stock − quantity needed by open jobs`. `shortage = max(0, −projected)`. `order qty = reorder level − projected` when projected falls below the reorder level.
- **Preventive maintenance:** *Overdue* when km remaining ≤ 0 or days remaining < 0; *Due Soon* within 500 km or 7 days.
- **IDs:** prefixed and sequential (`VEH-0001`, `JOB-0007` …). Counters never reuse an ID after deletion.
- **Deletion guard:** records referenced by other records (e.g. a vehicle with job cards) cannot be deleted.

## Project structure

```
HeavyCare/
├── index.html          app shell, login, shared form modal, print area
├── css/style.css       navy / white / grey industrial theme, responsive sidebar, print rules
├── js/db.js            LocalStorage data layer, seed data, backup import/export
├── js/calc.js          pure business logic (invoice, stock check, MRP, PM status)
├── js/app.js           auth, router, form engine, generic CRUD engine, all modules
├── tests/run-tests.js  unit tests for calculations and data layer (no dependencies)
├── tests/browser-smoke.js  optional end-to-end browser test (Playwright)
├── netlify.toml        Netlify build/publish and security headers
├── package.json        npm scripts (test, start)
└── README.md
```

## Testing

```bash
npm test                  # 16 unit tests: invoice, GST, discount, MRP, PM dates, IDs, backup
```

Optional end-to-end run (Chromium via Playwright):

```bash
npm i -D playwright
npx playwright install chromium
node tests/browser-smoke.js
```

The smoke test covers login (valid and invalid), every route, add-vehicle validation, job start → parts → completion with stock decrement, blocked completion on shortage, complaint-to-job conversion, invoice generation with GST, MRP shortage display, stock receipt and logout. It stubs the CDN libraries so it runs offline.

## Deploy to Netlify

**Option A – drag and drop:** in Netlify, *Add new site → Deploy manually* and drop the `HeavyCare` folder.

**Option B – Git:**
1. Push the folder to GitHub/GitLab.
2. In Netlify: *Add new site → Import an existing project*.
3. Build command: *(leave empty)*. Publish directory: `.` (already set in `netlify.toml`).
4. Deploy.

No environment variables are needed.

## Limitations (read before production use)

- **Authentication is a demo.** Users and passwords are stored in the browser's LocalStorage. It is not secure and must not be used for real customer data without a server-side login.
- **Data is per browser.** Each browser and device has its own copy. Use *Settings → Export backup* to move data, and export regularly.
- **LocalStorage limit** is roughly 5 MB per site; very large fleets should move to a database later.
- **Waze** deep links start navigation from the device's current location; Waze cannot take a custom starting point.
- **Tax** is a single GST rate applied to the taxable value. Split CGST/SGST or HSN codes are not included.

## Files you should not need to edit

`js/calc.js` contains the business formulas. Change it only when a rule changes, and update `tests/run-tests.js` to match.
