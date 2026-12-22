import type { ProofEdge, ProofNode } from '../types';

export const CLAIM_MS = 72 * 3600 * 1000;
const settled = (n: ProofNode) => n.status === 'verified' || n.status === 'literature';
export const activeClaim = (n: ProofNode) =>
  n.claimedById && Date.now() - Date.parse(n.claimedAt ?? '') < CLAIM_MS ? n.claimedById : null;

// Convention (as in the seed data): a depends_on edge runs prerequisite -> dependent.
export function downstream(id: string, edges: ProofEdge[]): Set<string> {
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const e of edges)
      if (e.relation === 'depends_on' && e.source === cur && !seen.has(e.target)) {
        seen.add(e.target);
        stack.push(e.target);
      }
  }
  return seen;
}

export function unmet(id: string, nodes: ProofNode[], edges: ProofEdge[]): ProofNode[] {
  return nodes.filter(
    (n) => !settled(n) && edges.some((e) => e.relation === 'depends_on' && e.source === n.id && e.target === id)
  );
}

export function frontier(nodes: ProofNode[], edges: ProofEdge[]) {
  const open = nodes.filter((n) => !settled(n) && n.type !== 'dead_end');
  const ids = new Set(open.map((n) => n.id));
  return open
    .filter((n) => n.status !== 'blocked' && unmet(n.id, nodes, edges).length === 0)
    .map((node) => ({ node, unlocks: [...downstream(node.id, edges)].filter((i) => ids.has(i)).length }))
    .sort((a, b) => b.unlocks - a.unlocks);
}

/** Downgrades verified results that now rest on an unsettled prerequisite. Returns those changed. */
export function demoteUnsupported(fromId: string, nodes: ProofNode[], edges: ProofEdge[]): ProofNode[] {
  const affected = downstream(fromId, edges);
  const changed: ProofNode[] = [];
  for (let again = true; again; ) {
    again = false;
    for (const n of nodes)
      if (affected.has(n.id) && n.status === 'verified' && unmet(n.id, nodes, edges).length) {
        n.status = 'conjectured';
        n.updatedAt = new Date().toISOString();
        changed.push(n);
        again = true;
      }
  }
  return changed;
}
