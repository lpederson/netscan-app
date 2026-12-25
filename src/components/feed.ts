import { normalize } from '../analysis/domains';
import type { Connection, LookupEvent } from '../native/netscan';
import { connectionTitle } from './FeedItem';

/** One DNS request (a lookup) or IP request (a connection) in a list. */
export type FeedRow =
  | { kind: 'lookup'; key: string; event: LookupEvent }
  | { kind: 'connection'; key: string; connection: Connection };

export const rowTime = (row: FeedRow) =>
  row.kind === 'lookup' ? row.event.time : row.connection.time;
export const rowUid = (row: FeedRow) =>
  row.kind === 'lookup' ? row.event.uid : row.connection.uid;
/** The name it was for: the domain, or the connection's best name. */
export const rowName = (row: FeedRow) =>
  normalize(
    row.kind === 'lookup' ? row.event.domain : connectionTitle(row.connection),
  );
/** Why it was blocked; null if it wasn't. */
export const rowBlocked = (row: FeedRow) =>
  row.kind === 'lookup' ? row.event.blocked : row.connection.blocked;

/** Rows shown as one: newest first. */
export type Group<R> = { key: string; rows: R[]; oldest: number };

/**
 * Groups rows (newest first) with the same `keyOf`, each within `windowMs`
 * of the next, even with other rows in between. Stops at `limit` groups.
 */
export function groupRows<R extends FeedRow>(
  rows: R[],
  keyOf: (row: R) => string,
  windowMs: number,
  limit: number,
): Group<R>[] {
  const groups: Group<R>[] = [];
  const open = new Map<string, Group<R>>();
  for (const row of rows) {
    const key = keyOf(row);
    const time = rowTime(row);
    const group = open.get(key);
    if (group && group.oldest - time <= windowMs) {
      group.rows.push(row);
      group.oldest = time;
      continue;
    }
    if (groups.length === limit) break;
    const fresh = { key: row.key, rows: [row], oldest: time };
    groups.push(fresh);
    open.set(key, fresh);
  }
  return groups;
}

/** The DNS types of the lookups among `rows`, such as "A, AAAA". */
export function lookupTypes(rows: FeedRow[]): string {
  const types = new Set<string>();
  for (const row of rows) {
    if (row.kind === 'lookup') types.add(row.event.type);
  }
  return [...types].sort().join(', ');
}
