import type { ScopeQuery } from '../identity.js';

export function queryScope(url: URL, body?: { orgId?: string; spaceId?: string; actorId?: string }): ScopeQuery {
  const orgId = body?.orgId || url.searchParams.get('orgId') || undefined;
  const spaceId = body?.spaceId || url.searchParams.get('spaceId') || undefined;
  const actorId = body?.actorId || url.searchParams.get('actorId') || undefined;
  return { orgId, spaceId, actorId };
}
