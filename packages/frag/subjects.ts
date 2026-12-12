// T5: the subjects Grant can pick (SPEC "Packs"), each with the notes the prompt builder adds (prompt.ts). The picker is T6/T10.

export interface Subject {
  id: string;
  /** Shown to Grant. */
  name: string;
  /** One paragraph for the prompt: what to look for and how to answer. */
  promptNotes: string;
}

export const SUBJECTS: readonly Subject[] = [
  {
    id: "general",
    name: "General",
    promptNotes:
      "Subject: General. Work out what the image shows first (which program, document or object), then answer the question about it. If the question needs a specialist subject, answer what the image supports and say which details are missing.",
  },
  {
    id: "cad",
    name: "CAD",
    promptNotes:
      "Subject: CAD. Look for the CAD program, the open drawing or model, the active view, the selected entities, dimensions, layers, constraints and the command line or property panel. Quote dimensions, units and names exactly as shown; give steps by menu, ribbon or command names you can see.",
  },
  {
    id: "plc",
    name: "PLC/automation",
    promptNotes:
      "Subject: PLC/automation. Look for the programming software, the routine or rung, contacts, coils, timers, counters, function blocks, tag names and addresses, online/offline state, forces and faults. Quote tag names and addresses exactly; never guess a tag's value or wiring that is not shown, and treat any change to a running machine as needing care.",
  },
  {
    id: "windows",
    name: "Windows/software",
    promptNotes:
      "Subject: Windows/software. Look for the program and its version if shown, the window or dialog title, error codes and messages, settings pages and the state of controls. Quote error text exactly and give steps by the menu and button names on screen, starting with the safest fix.",
  },
  {
    id: "documents",
    name: "Documents",
    promptNotes:
      "Subject: Documents. Read the visible text, headings, tables, figures, page numbers and revision marks. Quote or summarise only what can be read; say when text is cut off, blurred or too small to read, and point to where in the document the answer is.",
  },
];

export const DEFAULT_SUBJECT_ID = "general";

/** The subject with this id; an unknown id is General. */
export function getSubject(id: string): Subject {
  return SUBJECTS.find((s) => s.id === id) ?? SUBJECTS[0];
}
