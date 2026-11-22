# Advisories for `minibank-mobile`

## `GHSA-jf85-cpcp-j695.osv.json`
- **Advisory ID:** `GHSA-jf85-cpcp-j695` (`CVE-2019-10744`)
- **Official Sources:**
  - https://api.osv.dev/v1/vulns/GHSA-jf85-cpcp-j695
  - https://github.com/advisories/GHSA-jf85-cpcp-j695
- **Ecosystem / Package:** `npm` / `lodash`
- **Affected Range:** `>= 0, < 4.17.12` (fixture pins `lodash@4.17.11`)
- **Fixed Version:** `4.17.12` (offline cache provides `vendor/lodash-4.17.21.tgz`)
- **Vulnerable Symbol:** `defaultsDeep` (Prototype Pollution via `{ constructor: { prototype: { ... } } }`)
- **Severity:** `CRITICAL` (`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:H`)
