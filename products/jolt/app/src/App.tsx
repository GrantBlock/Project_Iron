// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { defaultNettingSource } from "./shell/netting";
import { Shell } from "./shell/Shell";

export function App() {
  // One Netting source for the app's life (the Electron bridge, or the browser build's own Agent client).
  const [netting] = useState(() => defaultNettingSource());
  return <Shell netting={netting} />;
}
