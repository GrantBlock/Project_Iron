# App icons: status

Grant's icon pack, Rev 2 (2026-12-11), five apps, plus Hoard (added the same day) in speckle pixel art. Original notes: `README.txt`; overview: `preview.png`. Icon spec: `App_Icon_Design_Tokens.md` (rev 3, added 2026-12-12).

| App | Status (Grant 2026-12-11) | Coloured (outside the app) | Black-on-transparent |
| --- | --- | --- | --- |
| Collide | **Complete** (same as `products/collide/design-system/assets/logo/`) | white-on-blue `#4C87C4` | yes |
| Shatter | Draft (not yet complete) | white-on-olive `#6C7464` | yes |
| Frag | Draft (not yet complete) | white-on-umber `#5B3A29` | yes |
| Jolt | Draft (not yet complete) | white-on-flame `#E25822` | yes |
| Hoard | Draft (added 2026-12-11; `gen_hoard.py` is the generator script, not run here) | white-on-gold `#9A7420` | yes |
| Distill | Draft (added 2026-12-12; `gen_distill.py` is the generator script, not run here) | white-on-slate `#5C7474` | yes |
| Burst | Draft (added 2026-12-12; `burst_gen.py` is the generator script, not run here) | white-on-mauve `#8F8793` | yes |
| Netting (OS) | Draft. The app Netting became Shatter; the name now goes to **Netting OS**, which connects all the apps (Grant 2026-12-11) | white-on-black `#0B0B0A`, black ink (Grant 2026-12-12: stays black ink; slate `#5C7474` now belongs to Distill) | yes |

Rules (Grant 2026-12-10): the coloured icon is used outside the app (app icon, installer, taskbar, tray, shortcuts, browser favicon); inside the app the mark matches the text colour (draw the black-on-transparent pixels in `currentColor`). Apps use a draft icon only until Grant marks it complete; Shatter Run 1 keeps the icon in `products/shatter/design/icons/` until then.

2026-12-16: every icon set (coloured and black-on-transparent) now has `favicon-256.png`, rendered from its `<app>-icon-512.svg`; Hoard's `products/hoard/app/public/icons/` too. The Windows `icon.ico` of Jolt, Burst and Distill (`products/<app>/app/electron/icons/`) was rebuilt with 16, 24, 32, 48, 64, 128 and 256 px frames, as Collide, Frag and Shatter already had: electron-builder needs a 256 px frame for a Windows build. Rapid and Scramble have no icon set in this folder yet.
