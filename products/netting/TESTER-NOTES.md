# Netting core — Tester notes (checks agents can't do)

Lydia (Tester). Placeholders: host `[netting-host]`, `[headscale-url]`, PCs `[pc-1]`, `[pc-2]`, `[pc-3]`. Cloud runs use fakes for Headscale, GPU, OS metrics, VNC, clipboard, credential stores and the AI service (`SPEC.md` §8).

## Host checks (Grant, the Boxx) — NT14, NT16
- [ ] `SPEC.md` §7.1 install on the Boxx; reboot; the hub's Services tab is all green (NA1)
- [ ] GPU figures from `nvidia-smi` (NT04, NT10)
- [ ] DERP from a phone on cellular; Home shows "relayed"
- [ ] fail2ban ban and unban on 443
- [ ] Disk full; one mirror drive pulled → red on Services (NA15)

## Windows checks (Grant) — NT10, NT14
- [ ] Agent installs offline (resedit route), adds the CA after consent, stores its token in Credential Manager, uninstalls cleanly (NA16)
- [ ] NT14: build the offline Agent installer on Windows by the resedit route (`install/agent/windows/installer-spec.md`), no Wine; install, CA consent, Credential Manager token, uninstall leaves nothing behind (NA16)
- [ ] Clipboard private flags respected; a fake key is blocked and never reaches the host (NA7)
- [ ] UltraVNC starts only on request, View only first, stops on disconnect (NA11)
- [ ] Electron desktop app opens with the taskbar in order Netting, Shatter, Collide, Frag, Jolt, Distill, Burst (NA13)

## Linux PC checks (Grant) — NT10, NT11
- [ ] Agent `.deb` install and uninstall; libsecret token store
- [ ] Clips on X11 and on Wayland (`wl-clipboard`)
- [ ] x11vnc or wayvnc on request

## Per task
(added as tasks finish)
