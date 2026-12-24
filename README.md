# REWATER — Frontend v3 demo

Offline browser demo of the REWATER potable-grade target design. The app uses a simulated ESP32, local browser storage and no backend. It is demo data only and must not be used to manage real water or claim drinking-water safety.

## Run
Open `index.html` directly, or serve this folder over HTTP to enable the service worker / installable-app behaviour.

Demo account:
- Email: `admin@rewater.demo`
- Password: `rewater`

## v3 structure
- `js/config.mock.js` — centralized mock device and operating thresholds.
- `js/limits.catalogue.js` — versioned draft limits catalogue transcribed from the requirements appendix. Verify every value against the official legal text before any compliance claim.
- `js/api.js` — local state, demo seed sites and storage boundary.
- `js/simulator.js` — simulated ESP32, sleep/wake, valve paths and mock events.
- `js/quality.js` — sensor operating status kept separate from laboratory sample verdicts.
- `js/alerts.js` — alert lifecycle and v3 alert metadata.
- `js/charts.js` — SVG gauges and charts.
- `js/i18n.js` — French and Arabic strings; Arabic remains subject to native-speaker review.
- `js/app.js` — interface and screen routing.

## Main v3 behaviours
- Potable-grade target banner on login and authenticated screens. Sensor values are indicative only; laboratory confirmation is required.
- Operating decision based on turbidity (5 NTU) and conductivity (2,800 µS/cm). TDS is displayed as a converted value and is not used in place of the conductivity limit.
- Three tank levels; Path A to storage, Path B back to filtration, and stopped state.
- Mock sleep/wake state for low first-tank level; commands can queue while sleeping.
- Mock hotel and laboratory demo sites, with a disconnected site.
- Batch list and rejected-batch alert linkage.
- Lab sample entry form with parameter-by-parameter checks from the draft catalogue.
- Filter stack, lab module panel and expanded simulation controls.
- French/Arabic layout, RTL support and offline service-worker cache.

## Important limits
This is a frontend demo, not a certified water-quality system. The legal applicability and transcription of the cited Algerian decree must be checked. Sensors do not measure every parameter in the decree; the application must not infer potability from sensor readings. Some advanced v3 items remain mock/demo implementations (including long-term IndexedDB history retention, 30-day generated history, full batch trend charts, complete lifecycle analytics, full deactivation workflow and Bluetooth GATT protocol). The Bluetooth control only opens the browser device picker.


## v4 changes (demo data + clean-up)
- **Mock ESP32 history** — `Sim.seedHistory()` now builds a deterministic 5-minute live history per site (TDS, turbidity, temperature, flow, tank levels) that ends exactly on the current value, plus 7 days of 30-minute history for the History screen (`Sim.series()`). The simulated device also adds small live jitter, so curves keep moving.
- **Mock alerts, batches, commands** — `js/api.js` (`MOCK_ALERTS`, `MOCK_BATCHES`, `MOCK_COMMANDS`, `MOCK_EVENTS`) seeds open (back in range, awaiting acknowledgement) and resolved alerts, past batches (one rejected per site where relevant), valve commands and local-stop events. Edit those tables to change the demo. State version bumped to 4, so older browser state is replaced.
- **Fixes** — dashboard crashed every refresh (`q` / `latestLab` undefined) which left the chart, active alerts and device panel blank; Sites filter (`filter` undefined); simulator `pump()` (`cfg` undefined); stray `\n` text in `index.html`; unified batch lists (History now reads the same batches as the Lots screen); lab samples saved from the form now appear in the History table; `resolved` alert status now has a label and colour.
- **Naming / layout** — banner text is now « On donne une nouvelle vie à l’eau » (the lab-confirmation sentence stays next to it); nav entries have distinct icons (Lots, Historique, Maintenance, Paramètres); « Citerne » → « Bâche à eau »; dashboard first row is 3 gauges + valve; new stat cells, filter-stage cards, form alignment and a compact mobile menu.
