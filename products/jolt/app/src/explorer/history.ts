// SPDX-License-Identifier: AGPL-3.0-only
// T3: folder tabs and their own Back/Forward history (README "Prototype layout"; test/T3-CONTRACT.md section 11).
// Pure functions on immutable values, generic in the location type L. In both lists the nearest entry is last.

export interface Nav<L> {
  current: L;
  back: readonly L[];
  forward: readonly L[];
}

export interface Tabs<L> {
  tabs: readonly Nav<L>[];
  active: number;
}

export type Same<L> = (a: L, b: L) => boolean;

export const createNav = <L>(start: L): Nav<L> => ({ current: start, back: [], forward: [] });

/** Go to `to`: the current location goes on `back`, `forward` is cleared. No change when `to` is the current location. */
export function navigate<L>(nav: Nav<L>, to: L, same: Same<L> = Object.is): Nav<L> {
  if (same(nav.current, to)) return nav;
  return { current: to, back: [...nav.back, nav.current], forward: [] };
}

export function goBack<L>(nav: Nav<L>): Nav<L> {
  if (nav.back.length === 0) return nav;
  return { current: nav.back[nav.back.length - 1]!, back: nav.back.slice(0, -1), forward: [...nav.forward, nav.current] };
}

export function goForward<L>(nav: Nav<L>): Nav<L> {
  if (nav.forward.length === 0) return nav;
  return { current: nav.forward[nav.forward.length - 1]!, back: [...nav.back, nav.current], forward: nav.forward.slice(0, -1) };
}

export const canBack = <L>(nav: Nav<L>): boolean => nav.back.length > 0;
export const canForward = <L>(nav: Nav<L>): boolean => nav.forward.length > 0;

export const createTabs = <L>(start: L): Tabs<L> => ({ tabs: [createNav(start)], active: 0 });

export const activeNav = <L>(t: Tabs<L>): Nav<L> => t.tabs[t.active]!;

/** A new tab on `start` with an empty history, appended and brought to the front. */
export function openTab<L>(t: Tabs<L>, start: L): Tabs<L> {
  return { tabs: [...t.tabs, createNav(start)], active: t.tabs.length };
}

const valid = <L>(t: Tabs<L>, i: number) => Number.isInteger(i) && i >= 0 && i < t.tabs.length;

export function selectTab<L>(t: Tabs<L>, i: number): Tabs<L> {
  if (!valid(t, i) || i === t.active) return t;
  return { tabs: t.tabs, active: i };
}

/** Close tab `i`. The last tab leaves one new tab on `fallback`; otherwise the tab in front stays in front. */
export function closeTab<L>(t: Tabs<L>, i: number, fallback: L): Tabs<L> {
  if (!valid(t, i)) return t;
  if (t.tabs.length === 1) return createTabs(fallback);
  const tabs = t.tabs.filter((_, j) => j !== i);
  return { tabs, active: Math.min(i < t.active ? t.active - 1 : t.active, tabs.length - 1) };
}

const updateActive = <L>(t: Tabs<L>, f: (n: Nav<L>) => Nav<L>): Tabs<L> => {
  const cur = activeNav(t);
  const next = f(cur);
  if (next === cur) return t;
  return { tabs: t.tabs.map((n, j) => (j === t.active ? next : n)), active: t.active };
};

export const navigateActive = <L>(t: Tabs<L>, to: L, same?: Same<L>): Tabs<L> => updateActive(t, (n) => navigate(n, to, same));
export const backActive = <L>(t: Tabs<L>): Tabs<L> => updateActive(t, goBack);
export const forwardActive = <L>(t: Tabs<L>): Tabs<L> => updateActive(t, goForward);
