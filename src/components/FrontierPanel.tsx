import type { AppStateSnapshot } from '../types';
import { activeClaim, frontier } from '../lib/frontier';

export function FrontierPanel({ state, onSelect, onNotify }: {
  state: AppStateSnapshot;
  onSelect: (id: string) => void;
  onNotify: (msg: string) => void;
}) {
  const items = frontier(state.nodes, state.edges).slice(0, 5);
  const claim = async (id: string) => {
    const res = await fetch(`/api/graph/nodes/${id}/claim`, { method: 'POST' });
    if (!res.ok) onNotify((await res.json()).error);
  };
  return (
    <section className="mb-4 rounded-lg border border-current/20 p-3 text-sm">
      <h2 className="mb-2 font-semibold">Ready to work on</h2>
      {items.length === 0 && <p>No open result has all its prerequisites settled.</p>}
      <ul className="space-y-1">
        {items.map(({ node, unlocks }) => {
          const owner = activeClaim(node);
          const name = state.members.find((m) => m.id === owner)?.shortName;
          return (
            <li key={node.id} className="flex items-center justify-between gap-2">
              <button className="truncate text-left underline" onClick={() => onSelect(node.id)}>
                {node.code} {node.label}
              </button>
              <span className="shrink-0">
                unlocks {unlocks} ·{' '}
                <button className="rounded border border-current/30 px-2" onClick={() => void claim(node.id)}>
                  {!owner ? 'Claim' : owner === state.currentMemberId ? 'Release' : name}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
