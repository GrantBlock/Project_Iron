// S5 Settings, minimal (H3): server and device name, Forget this phone (asks first), cache size and Clear, theme,
// About and licenses (AGPLv3 + commercial, (A) until OPEN-10 is decided). The photo-metadata rule row is H5's.
import { useCallback, useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { cacheBytes, clearCache, formatBytes, wipe } from "../pairing/session";
import type { ThemeChoice } from "../shell/useTheme";

const THEMES: { id: ThemeChoice; label: string }[] = [
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
  { id: "system", label: "System" },
];

export function SettingsScreen({
  onBack,
  server,
  deviceName,
  themeChoice,
  setTheme,
}: {
  onBack: () => void;
  server: string;
  deviceName: string | null;
  themeChoice: ThemeChoice;
  setTheme: (c: ThemeChoice) => void;
}) {
  const [bytes, setBytes] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [about, setAbout] = useState(false);

  const refresh = useCallback(() => {
    cacheBytes().then(setBytes, () => setBytes(0));
  }, []);
  useEffect(refresh, [refresh]);

  return (
    <section className="screen settings" data-testid="screen-settings" aria-labelledby="settings-heading">
      <button type="button" className="back-button" data-testid="settings-back" onClick={onBack}>
        <Icon name="back" size={20} strokeWidth={2} />
        <span>Back</span>
      </button>
      <h1 id="settings-heading" className="settings__title">
        Settings
      </h1>

      <div className="settings__group">
        <div className="settings__row">
          <span className="settings__label">Server</span>
          <span className="settings__value" data-testid="settings-server">
            {server}
          </span>
        </div>
        <div className="settings__row">
          <span className="settings__label">This phone</span>
          <span className="settings__value" data-testid="settings-device-name">
            {deviceName ?? "Not named"}
          </span>
        </div>
        <button type="button" className="settings__button settings__button--danger" data-testid="forget-phone" onClick={() => setConfirming(true)}>
          Forget this phone
        </button>
      </div>

      <div className="settings__group">
        <div className="settings__row">
          <span className="settings__label">Cache</span>
          <span className="settings__value" data-testid="cache-size">
            {bytes === null ? "…" : formatBytes(bytes)}
          </span>
        </div>
        <button
          type="button"
          className="settings__button"
          data-testid="cache-clear"
          onClick={() => {
            void clearCache().finally(refresh);
          }}
        >
          Clear cache
        </button>
      </div>

      <div className="settings__group">
        <span className="settings__label">Theme</span>
        <div className="settings__segmented" role="group" aria-label="Theme">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className="settings__segment"
              data-testid={`theme-${t.id}`}
              aria-pressed={themeChoice === t.id}
              onClick={() => setTheme(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="settings__group">
        <button type="button" className="settings__button" data-testid="about-link" aria-expanded={about} onClick={() => setAbout((a) => !a)}>
          About and licenses
        </button>
        {about ? (
          <div className="settings__about" data-testid="about-panel">
            <p>Hoard is the phone app of Netting.</p>
            <p>
              Licenses: Hoard is free software under the GNU Affero General Public License v3 (AGPLv3). A commercial licence is also
              available.
            </p>
            <p>Fonts: Overpass and Overpass Mono, SIL Open Font License 1.1. Libraries: React, zod (MIT).</p>
          </div>
        ) : null}
      </div>

      {confirming ? (
        <div className="dialog-backdrop">
          <div className="dialog" data-testid="forget-dialog" role="alertdialog" aria-modal="true" aria-labelledby="forget-title" aria-describedby="forget-body">
            <h2 id="forget-title" className="dialog__title">
              Forget this phone?
            </h2>
            <p id="forget-body" className="dialog__body">
              Hoard deletes its device token, cached files and any notes not sent yet from this phone. You will need a new pairing code
              to use it again.
            </p>
            <div className="dialog__actions">
              <button type="button" className="settings__button" data-testid="forget-cancel" onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button type="button" className="settings__button settings__button--danger" data-testid="forget-confirm" onClick={() => void wipe("forget")}>
                Forget
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
