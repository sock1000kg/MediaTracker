import type { Query } from "@tanstack/react-query"

/**
 * For `refetchOnMount`: reopening a page reuses its cached list, unless something invalidated the list
 * while the page was closed. A plain `false` would ignore that too and leave the page stale.
 */
export const refetchIfInvalidated = (query: Pick<Query, "state">): boolean => query.state.isInvalidated
