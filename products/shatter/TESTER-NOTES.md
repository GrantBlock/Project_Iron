# Shatter: notes for Lydia (Tester) and Grant's Windows checks

2026-12-11 · Run 1. What is automated is listed per task; the **Windows** lines need a real check on Grant's PCs (no Windows, Tailscale or real VNC in the cloud).

Run (from `products/shatter/app`): `pnpm install && pnpm test && pnpm lint && pnpm e2e --trace off && xvfb-run -a pnpm e2e:electron --trace off && pnpm ref`.

## Run 1

(Filled in per task as tasks finish.)
