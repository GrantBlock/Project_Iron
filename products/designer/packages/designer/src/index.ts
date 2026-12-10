// Public API of @iron/designer. Styles: import "@iron/designer/tokens.css" (or the host's own
// tokens) and "@iron/designer/designer.css". Server helpers: "@iron/designer/server".
export { Designer, type DesignerProps } from "./Designer";
export {
  isDemo,
  type ChatClient,
  type DesignerHost,
  type DesignerUser,
  type LoadedModel,
  type MeshProvider,
  type ModelVersion,
  type SaveModelInput,
} from "./host";
export {
  emptyDesignerState,
  installDesignerTestHook,
  normalizeDesignerState,
  useDesignerTestHook,
  type DesignerDisplay,
  type DesignerState,
  type DesignerStateMessage,
  type DesignerStatePart,
  type DesignerTab,
  type DesignerTestHook,
  type DesignerView,
} from "./test-hook";
