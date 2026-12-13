// T10, test only: the in-page stand-in for the Shatter helper (e2e/t10-saved-chats.spec.ts). Loaded only by
// savedChats.ts in a dev build with ?fake or ?fakeVpn=1 and no window.shatter; never in a production or Electron build.
//   window.__shatterFake.chatHelper = { available: boolean (default true; false = no helper, R9),
//                                       requests: { node, kind, chatRef }[] (every request the adapter was given) }
// The field is added to window.__shatterFake in place (the other fakes' fields stay).
import type { ChatWindowAdapter } from "../native/helper/chat";

export interface FakeChatHelperControl {
  available: boolean;
  requests: { node: string; kind: string; chatRef: string }[];
}

export function createFakeChatHelper(win: Window) {
  const control: FakeChatHelperControl = { available: true, requests: [] };
  const w = win as unknown as { __shatterFake?: Record<string, unknown> };
  const adapter: ChatWindowAdapter = {
    async show(request) {
      control.requests.push({ node: request.node, kind: request.kind, chatRef: request.chatRef });
    },
  };
  return {
    /** Installed by the backend the shell keeps, so React's double effect in dev never leaves the page with the door
     *  of a closed fake. */
    install() {
      if (!w.__shatterFake) w.__shatterFake = {};
      w.__shatterFake.chatHelper = control;
    },
    adapter: () => (control.available ? adapter : null),
    close() {
      if (w.__shatterFake?.chatHelper === control) {
        delete w.__shatterFake.chatHelper;
        if (!Object.keys(w.__shatterFake).length) delete w.__shatterFake;
      }
    },
  };
}
