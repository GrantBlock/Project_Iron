/**
 * The viewer's look, the P08 prototype's: flat faces lit by one fixed light in model space,
 * faint edges, a steel-blue selected part, and a faint ground grid. Colours come from the design
 * tokens (CSS variables), so the host's tokens restyle the model.
 */
import { Color, LineBasicMaterial, ShaderMaterial, SRGBColorSpace, DoubleSide, Vector3 } from "three";

/** sRGB colour, each channel 0 … 1. */
export type Rgb = [number, number, number];

export interface ViewerColors {
  /** --bc-ink: edges and the grid. */
  ink: Rgb;
  /** --bc-surface-raised: the faces. */
  surface: Rgb;
  /** --bc-muted: Wire edges. */
  muted: Rgb;
  /** --bc-steel-blue: the selected part's faces. */
  blue: Rgb;
  /** --bc-steel-blue-text: the selected part's edges. */
  blueText: Rgb;
}

/**
 * The prototype's fallbacks, used when a token is missing. They mirror the P08 tokens
 * (`styles/tokens.css`, and the prototype's own `tok(...)||'#…'` defaults): keep them in step.
 */
export const DEFAULT_COLORS: Record<keyof ViewerColors, string> = {
  ink: "#ececed",
  surface: "#353538",
  muted: "#9d9da3",
  blue: "#4682b4",
  blueText: "#7faad0",
};

const TOKENS: Record<keyof ViewerColors, string> = {
  ink: "--bc-ink",
  surface: "--bc-surface-raised",
  muted: "--bc-muted",
  blue: "--bc-steel-blue",
  blueText: "--bc-steel-blue-text",
};

/** A CSS colour as sRGB 0 … 1; `fallback` when it does not parse. */
export function cssRgb(value: string, fallback: string): Rgb {
  const c = new Color();
  const v = value.trim();
  try {
    if (!v) throw new Error("empty");
    c.setStyle(v);
  } catch {
    c.setStyle(fallback);
  }
  const out = { r: 0, g: 0, b: 0 };
  c.getRGB(out, SRGBColorSpace);
  return [out.r, out.g, out.b];
}

/** The viewer's colours from the tokens in effect on `el`. */
export function readColors(el: Element): ViewerColors {
  const style = getComputedStyle(el);
  const pick = (k: keyof ViewerColors) => cssRgb(style.getPropertyValue(TOKENS[k]), DEFAULT_COLORS[k]);
  return { ink: pick("ink"), surface: pick("surface"), muted: pick("muted"), blue: pick("blue"), blueText: pick("blueText") };
}

export const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** The fixed light, in model space (y up): the prototype's (-0.45, 0.8, 0.55). */
export const LIGHT: [number, number, number] = (() => {
  const l = Math.hypot(-0.45, 0.8, 0.55);
  return [-0.45 / l, 0.8 / l, 0.55 / l];
})();

/**
 * A face's colour (sRGB) for a face whose model-space normal makes `lambert` (0 … 1) with the
 * light: from the base colour darkened by a quarter to the base lightened towards ink.
 */
export function faceColor(base: Rgb, ink: Rgb, inkMix: number, lambert: number): Rgb {
  return mixRgb(mixRgb(base, [0, 0, 0], 0.25), mixRgb(base, ink, inkMix), Math.min(1, 0.25 + Math.max(0, lambert) * 0.85));
}

const VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

// The face's normal from the screen-space derivatives of its position: flat shading for any mesh,
// pointing at the camera. The output is sRGB as is (no colour-space conversion), as the 2D canvas.
const FRAGMENT = /* glsl */ `
uniform vec3 dark;
uniform vec3 light;
uniform vec3 lightDir;
varying vec3 vWorld;
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float lambert = max(0.0, dot(n, lightDir));
  gl_FragColor = vec4(mix(dark, light, min(1.0, 0.25 + lambert * 0.85)), 1.0);
}`;

/** Flat-lit faces in `base` (the shaded look). */
export function faceMaterial(base: Rgb, ink: Rgb, inkMix: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      dark: { value: new Vector3(...mixRgb(base, [0, 0, 0], 0.25)) },
      light: { value: new Vector3(...mixRgb(base, ink, inkMix)) },
      lightDir: { value: new Vector3(...LIGHT) },
    },
    side: DoubleSide,
    // The edges are drawn on the faces: push the faces back a little so the edges win.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

/** Lines in `rgb` at `opacity`; `xray` draws them through faces (Wire shows every edge). */
export function lineMaterial(rgb: Rgb, opacity: number, xray = false): LineBasicMaterial {
  const color = new Color().setRGB(rgb[0], rgb[1], rgb[2], SRGBColorSpace);
  return new LineBasicMaterial({ color, opacity, transparent: true, depthWrite: false, depthTest: !xray });
}

/** Every material the viewer uses, made once per viewer and shared by all meshes. */
export interface ViewerMaterials {
  face: ShaderMaterial;
  faceSelected: ShaderMaterial;
  /** Wire: faces are not drawn (still picked). */
  faceHidden: ShaderMaterial;
  edge: LineBasicMaterial;
  edgeSelected: LineBasicMaterial;
  wire: LineBasicMaterial;
  wireSelected: LineBasicMaterial;
  grid: LineBasicMaterial;
}

/**
 * Wire edge opacity. The prototype strokes every face's outline with no faces drawn, so each edge
 * is stroked at least twice; one stroke here at the combined opacity comes closest. Shaded edges
 * keep the prototype's opacities: there they match its pixels best (screenshot diff, D04).
 */
const twice = (a: number) => 1 - (1 - a) * (1 - a);

export function createMaterials(c: ViewerColors): ViewerMaterials {
  const faceHidden = faceMaterial(c.surface, c.ink, 0.28);
  faceHidden.visible = false;
  return {
    face: faceMaterial(c.surface, c.ink, 0.28),
    faceSelected: faceMaterial(c.blue, c.ink, 0.35),
    faceHidden,
    edge: lineMaterial(c.ink, 0.2),
    edgeSelected: lineMaterial(c.blueText, 0.8),
    wire: lineMaterial(c.muted, twice(0.55), true),
    wireSelected: lineMaterial(c.blueText, 1, true),
    grid: lineMaterial(c.ink, 0.07),
  };
}

export function disposeMaterials(m: ViewerMaterials): void {
  for (const material of Object.values(m)) material.dispose();
}
