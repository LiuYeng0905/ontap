# Analytics testing
The production analytics retain existing anonymous browser IDs (localStorage key `hoho.access.browser.v2`).
Browser, student and feature recorders share the ID; sessionStorage is a backup for the same tab.
Separate browser profiles or cleared site data can still generate a separate ID. No fingerprint or IP is stored.
For manual QA, open a Hoho page with `?hoho_test=1` (or append `&hoho_test=1`), in a dedicated tab.
This opts that tab out of browser, feature and student analytics until the tab is closed or `?hoho_test=0` is opened.
Automated WebDriver contexts are also opted out. Do not use QA mode to validate counts recorded by normal visitors.
Run `node scripts/test_access_analytics.mjs` for offline analytics checks.
Existing rows are retained; anonymous historical IDs cannot safely be attributed to QA without evidence.

## New features checklist
For each new Hoho feature, remind the owner to add it to Statistics (Chức năng). Check the navigation event mapping in `visitor-analytics.js`, label in `analytics.js`, live `hoho_record_feature` allowlist and `access-analytics.sql`, cache versions, and tests. Preserve admin/QA exclusions and the 30-second deduplication rule.
