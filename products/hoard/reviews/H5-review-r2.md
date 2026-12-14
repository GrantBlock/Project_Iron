# H5 review r2 (Farengar, Reviewer, Team A), 2026-12-14

Branch `hoard/H5-jolt`, diff `b81604a..HEAD` (Hrongar 5f063b4, Planner test changes for ISSUES 17 and 18). **Verdict: PASS.**

Run here: `pnpm lint` pass; `pnpm test` 251 pass. e2e not run (Lydia runs it).

## r1 Must-fix, checked
1. Image blob type: fixed list by extension (png, jpg, gif, webp), bytes sniffed, SVG and HEIC download only; `x.png` + `image/svg+xml` gets `image/png` or no preview. Unit and e2e tests added. Fixed.
2. Clip Copy: `GET /jolt/clips/{id}` (ClipText), masked clips never fetched. e2e covers it. ISSUES 18 resolved. Fixed.
3. Location banner now says JPEG, PNG and WebP; HEIC row shows "Location not removed (HEIC)" (ISSUES 19, (A), for Grant); other formats refused. Fixed.
4. EXIF fail-closed: rewritten; thumbnail, XMP (main and extended), IPTC dropped; broken structure throws. Tests per byte order, Exif+XMP, PNG, WebP. Fixed.

## Deferred nits (not blockers)
- Duplicate-delivery test for part PUT / place POST (r1 nit 5) and e2e for `file.changed` and failed place (r1 nit 7) not added.
- CSP has no `frame-src` (H7 may frame ports); real PDF isolation by separate origin still a later PLAN item.
- Markdown inline cap (4000 chars) is a blunt fix; fine for Run 1.
- `/jolt/clips/{id}` is Draft (not yet approved by Grant); add to SPEC table on approval.
