// Local ESLint rule: the @iron/designer package never imports from the standalone shell (app/).
// RUN.md, "Standalone first": the package moves into the website later, so it must not depend
// on anything in products/designer/app. Flags, in import / export-from / import() / require():
//   - relative paths that resolve inside the app folder (e.g. "../../../app/lib/local-host"),
//   - the app's package name ("@iron/designer-app" and its subpaths),
//   - the app's "@/..." path alias.
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
/** products/designer/app */
export const APP_DIR = path.resolve(here, "../../../app");
export const APP_PACKAGE = "@iron/designer-app";

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Why `source`, imported from `filename`, reaches the app; null when it does not. */
export function appImportReason(source, filename) {
  if (source === APP_PACKAGE || source.startsWith(`${APP_PACKAGE}/`)) return `the app package "${APP_PACKAGE}"`;
  if (source === "@" || source.startsWith("@/")) return 'the app\'s "@/" path alias';
  if (source.startsWith(".") || path.isAbsolute(source)) {
    const target = path.resolve(path.dirname(filename), source);
    if (isInside(target, APP_DIR)) return "a file inside products/designer/app";
  }
  return null;
}

const rule = {
  meta: {
    type: "problem",
    docs: { description: "Disallow imports from the standalone shell (products/designer/app) in @iron/designer" },
    schema: [],
    messages: {
      appImport:
        "@iron/designer must not import from the app shell ({{reason}}: '{{source}}'). Pass it in through DesignerHost instead.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename();
    /** The import path of a string literal or a template literal without expressions. */
    function sourceOf(node) {
      if (!node) return null;
      if (node.type === "Literal" && typeof node.value === "string") return node.value;
      if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked;
      return null;
    }
    function check(node) {
      const source = sourceOf(node);
      if (source === null) return;
      const reason = appImportReason(source, filename);
      if (reason) context.report({ node, messageId: "appImport", data: { reason, source } });
    }
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportEqualsDeclaration: (node) => check(node.moduleReference?.expression),
      CallExpression: (node) => {
        if (node.callee.type === "Identifier" && node.callee.name === "require") check(node.arguments[0]);
      },
    };
  },
};

export default { meta: { name: "iron-designer" }, rules: { "no-app-imports": rule } };
