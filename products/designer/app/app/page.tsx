import { demoFlags } from "../lib/server-config";
import { modelIdParam } from "../lib/model-id";
import { DesignerPage } from "./designer-page";

// Read the keys per request (server side), so a key added to .env.local takes effect on restart
// without a rebuild. Only the demo flags go to the browser.
export const dynamic = "force-dynamic";

/** `?model=<id>` (D08): the local store's model the versions are saved under; default the design's id. */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { meshDemo, chatDemo } = demoFlags();
  const modelId = modelIdParam((await searchParams).model);
  return <DesignerPage meshDemo={meshDemo} chatDemo={chatDemo} modelId={modelId} />;
}
