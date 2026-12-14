// S5 Settings, minimal (H3): server and device name, Forget this phone (asks first), cache size and Clear, theme,
// About and licenses (AGPLv3 + commercial, (A) until OPEN-10 is decided), and the photo rule (H5, OPEN-9 A).
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Icon } from "../components/Icon";
import { forgetListings } from "../jolt/files";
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
  const [forgetting, setForgetting] = useState(false);
  const [forgetError, setForgetError] = useState<string | null>(null);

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
            forgetListings();
            void clearCache().finally(refresh);
          }}
        >
          Clear cache
        </button>
      </div>

      <div className="settings__group">
        <div className="settings__row">
          <span className="settings__label">Photos</span>
          <span className="settings__value" data-testid="settings-photo-rule">
            Location removed before upload; date, camera and orientation kept
          </span>
        </div>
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
        <ConfirmDialog
          id="forget"
          title="Forget this phone?"
          confirmLabel="Forget"
          busy={forgetting}
          error={forgetError}
          onCancel={() => {
            setConfirming(false);
            setForgetError(null);
          }}
          onConfirm={() => {
            setForgetting(true);
            setForgetError(null);
            wipe("forget").catch(() => {
              setForgetting(false);
              setForgetError("Hoard could not delete the device token, so this phone is still paired. Try again.");
            });
          }}
        >
          Hoard deletes its device token, cached files and any notes not sent yet from this phone. You will need a new pairing
          code to use it again.
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
