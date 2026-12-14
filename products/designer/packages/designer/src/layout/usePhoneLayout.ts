import { useLayoutEffect, useState } from "react";

/**
 * The phone layout's breakpoint. designer.css switches the layout with the same media query, so
 * the page never flashes the desktop layout on a phone; this hook only reports it (the test hook's
 * `phone`). The prototype decides once at load from a coarse pointer on a screen of 760 px or
 * less; the app follows the window width instead, so a narrow desktop window gets the phone
 * layout too (A).
 */
export const PHONE_QUERY = "(max-width: 760px)";

export function usePhoneLayout(): boolean {
  const [phone, setPhone] = useState(false);
  useLayoutEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(PHONE_QUERY);
    const update = () => setPhone(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return phone;
}
