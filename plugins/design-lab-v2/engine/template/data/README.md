# Sample data (`sample-data.json`)

Every probe, F0 sketch, sculpt prototype, hardened app and F3 build reads the same realistic domain
data from `data/sample-data.json` (copied into prototype `app/data.js` as `window.DATA = ...`).

## Three switchable data profiles

To prevent "Dribbble-clean data" prototypes that crack under real scale or empty first-runs,
`sample-data.json` includes three complete profiles under `profiles`:

- **`typical`** (default): realistic everyday state covering every scenario in `brief/people-and-scenarios.md`
  — also mirrored at top-level keys of `sample-data.json` for direct access.
- **`empty`**: first-run / nothing-yet / zero-match state for onboarding and empty-state checks.
- **`stress`**: whale-account / high-volume stress state (80–200+ items, very long names, accents
  and non-Latin text, extreme large/small/zero/negative numbers, `null` fields, permission limits).

Hardened (`Phase 3`) and hi-fi (`Phase 4`) prototypes expose `window.gateDataProfiles()` and
`window.gateSetDataProfile(name)` so both `capture.mjs --profiles` and the live Gate Board can
toggle profiles without rebuilding.
