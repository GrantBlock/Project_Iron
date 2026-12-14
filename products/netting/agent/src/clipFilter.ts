// SPDX-License-Identifier: Apache-2.0
// @netting/clip-filter interface for the Agent. The Jolt package (products/jolt/clip-filter, Apache-2.0) is not a
// workspace package here, so ./clip-filter holds an attributed copy of its rules (A); results match the Jolt package.
export { filterClip, RULES, DEFAULT_DENYLIST } from "./clip-filter/index";
export type { FilterInput, FilterSettings, FilterResult, ClipType } from "./clip-filter/index";
