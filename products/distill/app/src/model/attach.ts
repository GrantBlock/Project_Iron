// SPDX-License-Identifier: AGPL-3.0-only
// Attachment classification from a link target.
export type AttachmentKind = "image" | "pdf" | "excalidraw" | "audio" | "transcript" | "ai-notes" | "file";

export function classifyAttachment(target: string): { kind: AttachmentKind; ref: "assets" | "jolt-link" } {
  const ref = /^(jolt:\/\/|\/|\\\\|[A-Za-z]:[\\/])/.test(target) ? "jolt-link" : "assets";
  const name = target.replace(/[#?].*$/, "").toLowerCase();
  const base = name.split(/[\\/]/).pop() ?? name;
  let kind: AttachmentKind = "file";
  if (name.endsWith(".transcript.md")) kind = "transcript";
  else if (name.endsWith(".excalidraw.md") || name.endsWith(".excalidraw")) kind = "excalidraw";
  else if (base === "ai-notes.md") kind = "ai-notes";
  else if (/\.(png|jpe?g|gif|webp|svg)$/.test(name)) kind = "image";
  else if (name.endsWith(".pdf")) kind = "pdf";
  else if (/\.(m4a|mp3|wav|ogg|webm|flac)$/.test(name)) kind = "audio";
  return { kind, ref };
}
