import type { JsonObject } from "@ccedit/core";
import { assetsOf } from "@ccedit/workspace";

/** The card's main icon is an embedded file: core's PNG writer takes it as the picture when the card has no stored
 * one (a CHARX card's main icon), so such a card has a main picture for PNG export. */
export function hasEmbeddedMainIcon(card: JsonObject): boolean {
  return assetsOf(card).some((a) => a.type === "icon" && a.name === "main" && typeof a.uri === "string" && a.uri.startsWith("embeded://"));
}
