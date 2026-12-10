// The chat editor's tools as Claude sees them (JSON schemas) and the system prompt. The schemas
// match the validators in validate.ts, which check every tool call again before it is applied.
import { MAX_PROMPT_LENGTH } from "../mesh/errors";
import { CHAT_LIMITS, type ChatDesignContext, type ChatOperationType } from "./types";

export interface ChatToolDefinition {
  name: ChatOperationType;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties: false;
  };
}

const vec3 = (description: string, min: number, max: number, exclusiveMinimum = false) => ({
  type: "array",
  description,
  items: exclusiveMinimum ? { type: "number", exclusiveMinimum: min, maximum: max } : { type: "number", minimum: min, maximum: max },
  minItems: 3,
  maxItems: 3,
});

const partName = (whole: string) => ({
  type: "string",
  maxLength: CHAT_LIMITS.name,
  description: `Exact name of a part of the current version, from the design context. ${whole}`,
});

/** The six tools of RUN.md ("How the chat editor works"). */
export const CHAT_TOOLS: readonly ChatToolDefinition[] = [
  {
    name: "generate_mesh",
    description:
      "Start generating a new 3D mesh from a text description with the mesh provider. Use it when the person asks for a new part or model that the current design cannot become by scaling, moving, turning, recoloring or hiding parts. The mesh is added as a new version when it is ready (30 s to a few minutes).",
    input_schema: {
      type: "object",
      properties: { prompt: { type: "string", minLength: 1, maxLength: MAX_PROMPT_LENGTH, description: "What to make, in plain words, with sizes in mm where known." } },
      required: ["prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "refine_mesh",
    description:
      "Start a new mesh made from an existing version's mesh, guided by a prompt (a variant or a more detailed pass). Added as a new version when it is ready.",
    input_schema: {
      type: "object",
      properties: {
        version: { type: "string", maxLength: CHAT_LIMITS.name, description: 'Exact version name, e.g. "Original" or "Alternative A".' },
        prompt: { type: "string", minLength: 1, maxLength: MAX_PROMPT_LENGTH, description: "What the new mesh should change or add." },
      },
      required: ["version", "prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "transform",
    description:
      "Resize, move or turn a part, or resize the whole model. Sizes are the NEW bounding box [L, W, H] in whole millimetres (L along x, W the depth, H the height), not factors: to make a 985 mm wide model 200 mm wider, send its full new size with W = 1185. Leave out part to scale the whole model (all parts scale by the same factors); moving and turning need a part. Applied at once and saved as a new version.",
    input_schema: {
      type: "object",
      properties: {
        part: partName("Leave out to scale the whole model."),
        scale_xyz_mm: vec3("New size [L, W, H] in mm.", 0, CHAT_LIMITS.mm, true),
        translate_mm: vec3("Move [x, y, z] in mm, added to the part's position.", -CHAT_LIMITS.mm, CHAT_LIMITS.mm),
        rotate_deg: vec3("Turn [x, y, z] in degrees about the part's centre.", -CHAT_LIMITS.deg, CHAT_LIMITS.deg),
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: "set_material",
    description: "Set the material of a part, or of every part when part is left out. Applied at once and saved as a new version.",
    input_schema: {
      type: "object",
      properties: {
        part: partName("Leave out to set every part."),
        material: { type: "string", minLength: 1, maxLength: CHAT_LIMITS.name, description: 'Material name, e.g. "Stainless steel 304".' },
      },
      required: ["material"],
      additionalProperties: false,
    },
  },
  {
    name: "set_visibility",
    description: "Hide or show a part. Applied at once and saved as a new version.",
    input_schema: {
      type: "object",
      properties: { part: partName(""), shown: { type: "boolean", description: "false hides the part, true shows it." } },
      required: ["part", "shown"],
      additionalProperties: false,
    },
  },
  {
    name: "ask_user",
    description: "Ask the person one short question when the request is unclear or names something the design does not have. Use it instead of guessing.",
    input_schema: {
      type: "object",
      properties: { question: { type: "string", minLength: 1, maxLength: 1000 } },
      required: ["question"],
      additionalProperties: false,
    },
  },
];

/** Instructions that do not change between requests (cached). */
export const CHAT_SYSTEM_PROMPT = `You are the chat editor of a 3D designer for industrial equipment (conveyors, frames, guards, drives). The person describes a change in plain words; you make it with the tools.

How edits work:
- Every request that changes the model makes ONE new version from the current version. The app names it (Alternative C, D, ...) and says so after your reply, so do not name the new version yourself.
- transform, set_material and set_visibility apply at once. generate_mesh and refine_mesh start a mesh job that takes 30 s to a few minutes.
- Meshes are made for looks, not exact CAD: you can scale, move or turn a whole part, but not one feature of a part (a bore, a hole, one leg). Say so briefly when asked for that, and offer the nearest edit.
- All sizes are whole millimetres, [L, W, H]: L along x, W the depth, H the height. transform takes the new size, not a factor or a difference.
- Use only part and version names from the design context. When "it" or "this" is used and a part is selected, it means the selected part; with nothing selected it means the whole model.
- If the request is unclear, call ask_user instead of guessing.

Reply in one or two short plain sentences that say what you changed, with sizes in mm. No markdown, no lists.`;

/** The design context as the second system block (changes with every request). */
export function designPrompt(design: ChatDesignContext): string {
  return `The design context (JSON, sizes in mm as [L, W, H]):\n${JSON.stringify(design)}`;
}
