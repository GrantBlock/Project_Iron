// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import type { ExplorerSource } from "./explorer/source";
import { browserExplorerSource, defaultClipSource, defaultHostApps, defaultNettingSource, defaultPinSource, defaultRequestSource, defaultSettingsSource } from "./shell/netting";
import { Shell } from "./shell/Shell";

export interface AppProps {
  /** T3: the Electron bridge's explorer source (read before the first render, main.tsx); absent in the browser build. */
  explorer?: ExplorerSource | null;
}

export function App({ explorer }: AppProps = {}) {
  // One Netting source for the app's life (the Electron bridge, or the browser build's own Agent client).
  const [netting] = useState(() => defaultNettingSource());
  // T3: Shared: the Electron bridge, or the browser build's Agent (the same client as the Netting status).
  const [source] = useState(() => explorer ?? browserExplorerSource());
  // T6: the clip history: the Electron bridge, or the browser build's Agent.
  const [clips] = useState(() => defaultClipSource());
  // T7: pins and other PCs' clips: the Electron bridge, or the browser build's Agent.
  const [pins] = useState(() => defaultPinSource());
  // T8: host apps' registrations (the approval prompt) and `open`.
  const [hostApps] = useState(() => defaultHostApps());
  // T9: Settings: settings.json through the bridge, or localStorage and the browser build's Agent.
  const [settings] = useState(() => defaultSettingsSource());
  // R2-2: host apps' pick requests (a request tab each).
  const [requests] = useState(() => defaultRequestSource());
  return <Shell netting={netting} explorer={source} clipboard={clips} pins={pins} hostApps={hostApps} settings={settings} requests={requests} />;
}
