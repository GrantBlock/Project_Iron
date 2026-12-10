import { demoFlags } from "../lib/server-config";
import { DesignerPage } from "./designer-page";

// Read the keys per request (server side), so a key added to .env.local takes effect on restart
// without a rebuild. Only the demo flags go to the browser.
export const dynamic = "force-dynamic";

export default function Home() {
  const { meshDemo, chatDemo } = demoFlags();
  return <DesignerPage meshDemo={meshDemo} chatDemo={chatDemo} />;
}
