import { useEffect, useState, type ReactNode } from 'react';
import type { AppStateSnapshot, Approach, PriorSource } from '../types';
import { Insights, type Research } from './Insights';
import { activeClaim } from '../lib/frontier';

const field = 'w-full rounded border border-current/30 bg-transparent px-2 py-1';
const btn = 'rounded border border-current/30 px-2 py-1';

export function ResearchPanel({ state, selectedNodeId, selected, onFilter, onSelectApproach, onSelectNode, onNotify }: {
  state: AppStateSnapshot;
  selectedNodeId: string | null | undefined;
  selected: Approach | null;
  onFilter: (nodeIds: string[] | null) => void;
  onSelectApproach: (a: Approach | null) => void;
  onSelectNode: (id: string) => void;
  onNotify: (msg: string) => void;
}) {
  const [approaches, setApproaches] = useState<Approach[]>([]);
  const [sources, setSources] = useState<PriorSource[]>([]);
  const [research, setResearch] = useState<Research | null>(null);
  const load = async () => {
    const res = await fetch('/api/research');
    if (!res.ok) return;
    const d = await res.json();
    setApproaches(d.approaches);
    setSources(d.sources);
    setResearch(d);
    onSelectApproach(d.approaches.find((a: Approach) => a.id === selected?.id) ?? null);
  };
  useEffect(() => {
    void load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [selected?.id]);

  const send = async (url: string, body: unknown) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json();
    if (!res.ok) onNotify(d.error);
    else await load();
    return d;
  };

  const open = state.nodes.filter((n) => !['verified', 'literature'].includes(n.status) && n.type !== 'dead_end');
  const days = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400000));
  const nodePicker = (
    <select name="nodeIds" multiple className={field} aria-label="Linked lemmas">
      {state.nodes.map((n) => <option key={n.id} value={n.id}>{n.code} {n.label}</option>)}
    </select>
  );
  const form = (url: string, children: ReactNode) => (
    <form className="mt-2 space-y-1" onSubmit={async (e) => {
      e.preventDefault();
      const el = e.currentTarget;
      const f = new FormData(el);
      const d = await send(url, { ...Object.fromEntries(f), nodeIds: f.getAll('nodeIds') });
      if (!d.error) el.reset();
    }}>{children}<button className={btn}>Save</button></form>
  );
  const node = state.nodes.find((n) => n.id === selectedNodeId);

  return (
    <section className="mb-4 space-y-3 rounded-lg border border-current/20 p-3 text-sm">
      <h2 className="font-semibold">Approaches against open lemmas</h2>
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-1">
          <thead><tr><th />{open.map((n) => <th key={n.id} title={n.label}><button onClick={() => onSelectNode(n.id)}>{n.code}</button></th>)}</tr></thead>
          <tbody>
            {approaches.map((a) => (
              <tr key={a.id}>
                <th className="text-left">
                  <button className={selected?.id === a.id ? 'font-bold underline' : 'underline'} onClick={() => onSelectApproach(selected?.id === a.id ? null : a)}>{a.name}</button>
                  {a.stalledNote && <div className="max-w-48 font-normal">Stalled: {a.stalledNote}</div>}
                </th>
                {open.map((n) => {
                  if (!a.nodeIds.includes(n.id)) return <td key={n.id} />;
                  const age = days(n.updatedAt);
                  const shared = approaches.filter((x) => x.nodeIds.includes(n.id)).length;
                  const colour = n.status === 'blocked' ? 'bg-red-500/40' : age < 7 ? 'bg-green-500/40' : age < 21 ? 'bg-amber-500/40' : 'bg-slate-500/30';
                  return (
                    <td key={n.id} className={`rounded px-2 text-center ${colour}`}>
                      {n.status === 'blocked' ? 'blocked ' : ''}{age}d{activeClaim(n) ? ' ●' : ''}{shared > 1 ? ` ×${shared}` : ''}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>Days since the lemma changed. Green under 7, amber under 21, grey older, red blocked. ● claimed, ×n shared. Select an approach to see its subgraph.</p>

      {selected?.authorIds && <p>Authors: {selected.authorIds.map((i) => state.members.find((m) => m.id === i)?.shortName).join(', ')}</p>}
      {research && <Insights state={state} data={research} onFilter={onFilter}
        onRelate={(a, b, kind) => void send('/api/relations', { a, b, kind })} />}

      <details key={selected?.id ?? 'new'}>
        <summary>{selected ? `Edit ${selected.name}` : 'New approach'}</summary>
        {form('/api/approaches', <>
          <input type="hidden" name="id" value={selected?.id ?? ''} />
          <input name="name" required defaultValue={selected?.name} placeholder="Name" className={field} />
          <textarea name="description" defaultValue={selected?.description} placeholder="The idea of this approach" className={field} />
          <select name="goalId" defaultValue={selected?.goalId} className={field} aria-label="Goal">
            <option value="">Goal…</option>
            {state.nodes.map((n) => <option key={n.id} value={n.id}>{n.code} {n.label}</option>)}
          </select>
          <input name="stalledNote" defaultValue={selected?.stalledNote} placeholder="Why it stalled (blank if active)" className={field} />
          <select name="nodeIds" multiple defaultValue={selected?.nodeIds} className={field} aria-label="Lemmas">
            {state.nodes.map((n) => <option key={n.id} value={n.id}>{n.code} {n.label}</option>)}
          </select>
        </>)}
      </details>

      <details>
        <summary>Prior art ({sources.length})</summary>
        {sources.map((s) => (
          <article key={s.id} className="mt-2">
            <strong>{s.link ? <a className="underline" href={s.link} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</strong>
            <p>Proves: {s.summary}</p>
            <p>Assumes: {s.assumptions}</p>
            <p>Lemmas: {state.nodes.filter((n) => s.nodeIds.includes(n.id)).map((n) => n.code).join(', ') || 'none'}</p>
          </article>
        ))}
        {form('/api/sources', <>
          <input name="title" required placeholder="Title and authors" className={field} />
          <input name="link" type="url" placeholder="Link (optional)" className={field} />
          <textarea name="summary" required placeholder="What it proves, in your own words" className={field} />
          <textarea name="assumptions" required placeholder="Under which assumptions" className={field} />
          {nodePicker}
        </>)}
      </details>

      {node?.leanSignature && (
        <details key={node.id}>
          <summary>Lean check for {node.code}</summary>
          <form className="mt-2 space-y-1" onSubmit={async (e) => {
            e.preventDefault();
            const source = new FormData(e.currentTarget).get('source');
            const d = await send(`/api/graph/nodes/${node.id}/lean-check`, { source });
            if (d.output !== undefined) onNotify(d.ok ? 'Lean accepted the file.' : d.output.slice(0, 300));
          }}>
            <textarea name="source" rows={6} required defaultValue={node.leanSignature} className={`${field} font-mono`} />
            <button className={btn}>Compile</button>
          </form>
        </details>
      )}
    </section>
  );
}
