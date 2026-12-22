import { useState } from 'react';
import type { AppStateSnapshot, Approach, AuditEntry, PriorSource, Relation } from '../types';
import { activeClaim } from '../lib/frontier';

export interface Research {
  approaches: Approach[];
  sources: PriorSource[];
  relations: Relation[];
  history: AuditEntry[];
  textSim: Record<string, number> | null;
}

const MARK: Record<string, string> = { proposed: 'P', developed: 'D', checked: 'C', blocker: 'B' };
function kind(e: AuditEntry) {
  if (e.action === 'DEAD_END_RECORDED' || ['blocked', 'dead_end'].includes(String(e.metadata?.status))) return 'blocker';
  if (e.action === 'PROOF_NODE_CREATED') return 'proposed';
  if (e.metadata?.status === 'verified') return 'checked';
  return 'developed';
}
const jaccard = (a: Set<string>, b: Set<string>) => {
  const both = [...a].filter((x) => b.has(x));
  return { both, score: both.length / (new Set([...a, ...b]).size || 1) };
};

export function Insights({ state, data, onFilter, onRelate }: {
  state: AppStateSnapshot;
  data: Research;
  onFilter: (nodeIds: string[] | null) => void;
  onRelate: (a: string, b: string, kind: string) => void;
}) {
  const { approaches, sources, history } = data;
  const [weights, setWeights] = useState([50, 20, 15, 15]);
  const [pair, setPair] = useState('');
  const [picked, setPicked] = useState('');
  const code = (id: string) => state.nodes.find((n) => n.id === id)?.code ?? sources.find((s) => s.id === id)?.title ?? id;

  const prerequisites = (ids: string[]) => {
    const seen = new Set<string>();
    const stack = [...ids];
    while (stack.length) {
      const cur = stack.pop();
      for (const e of state.edges)
        if (e.relation === 'depends_on' && e.target === cur && !seen.has(e.source)) {
          seen.add(e.source);
          stack.push(e.source);
        }
    }
    return seen;
  };
  const facts = approaches.map((a) => ({
    lemmas: new Set(a.nodeIds),
    back: new Set([...prerequisites(a.nodeIds)].filter((i) => !a.nodeIds.includes(i))),
    art: new Set(sources.filter((s) => s.nodeIds.some((i) => a.nodeIds.includes(i))).map((s) => s.id)),
  }));
  const links = approaches.flatMap((a, i) => approaches.slice(i + 1).map((b, k) => {
    const j = i + 1 + k;
    const parts = [jaccard(facts[i].lemmas, facts[j].lemmas), jaccard(facts[i].back, facts[j].back), jaccard(facts[i].art, facts[j].art)];
    const key = [a.id, b.id].sort().join('|');
    const text = data.textSim?.[key];
    const values = [...parts.map((p) => p.score), text ?? 0];
    const used = weights.map((w, n) => (n === 3 && text === undefined ? 0 : w));
    const total = used.reduce((x, y) => x + y, 0) || 1;
    const override = data.relations.find((r) => r.key === key)?.kind;
    const score = override === 'same' ? 1 : override === 'duality' ? 0.75 : used.reduce((s, w, n) => s + w * values[n], 0) / total;
    return { i, j, a, b, key, score, override, text, parts };
  }));

  // Spring layout: the closer two approaches score, the shorter their target distance.
  const pos = approaches.map((_, i) => {
    const t = (2 * Math.PI * i) / approaches.length;
    return [200 + 110 * Math.cos(t), 150 + 100 * Math.sin(t)];
  });
  for (let step = 0; step < 200; step++)
    for (const l of links) {
      const dx = pos[l.j][0] - pos[l.i][0];
      const dy = pos[l.j][1] - pos[l.i][1];
      const d = Math.hypot(dx, dy) || 1;
      const move = (0.05 * (d - (60 + 180 * (1 - l.score)))) / d;
      pos[l.i][0] += dx * move; pos[l.i][1] += dy * move;
      pos[l.j][0] -= dx * move; pos[l.j][1] -= dy * move;
    }
  pos.forEach((p) => { p[0] = Math.max(30, Math.min(370, p[0])); p[1] = Math.max(20, Math.min(280, p[1])); });
  const chosen = links.find((l) => l.key === pair);

  const statusOf = (id: string) => {
    const n = state.nodes.find((x) => x.id === id);
    if (!n) return null;
    if (n.status === 'verified' || n.status === 'literature') return 0;
    if (n.status === 'blocked' || n.type === 'dead_end') return 2;
    return activeClaim(n) || history.some((e) => e.targetId === id && kind(e) === 'developed') ? 1 : 3;
  };
  const bars = ['bg-green-500', 'bg-amber-500', 'bg-red-500', 'bg-slate-400'];
  const labels = ['settled', 'in progress', 'blocked', 'untouched'];
  const work = history.filter((e) => e.targetType === 'proof_node' && !e.metadata?.automatic && !/CLAIM|RELEASE/.test(e.action));
  const times = history.map((e) => Date.parse(e.timestamp));
  const start = Math.min(...times), span = Math.max(1, Math.max(...times) - start);
  const who = (id: string) => state.members.find((m) => m.id === id)?.shortName ?? id;

  return (
    <div className="space-y-3">
      <details open>
        <summary className="font-semibold">Approach closeness</summary>
        <svg viewBox="0 0 400 300" className="w-full max-w-xl">
          {links.filter((l) => l.score > 0).map((l) => (
            <g key={l.key} onClick={() => setPair(l.key)} className="cursor-pointer">
              <line x1={pos[l.i][0]} y1={pos[l.i][1]} x2={pos[l.j][0]} y2={pos[l.j][1]} stroke="currentColor" opacity={0.5}
                strokeWidth={1 + 7 * l.score} strokeDasharray={l.override === 'duality' ? '6 4' : undefined} />
              <text x={(pos[l.i][0] + pos[l.j][0]) / 2} y={(pos[l.i][1] + pos[l.j][1]) / 2} fontSize="10" textAnchor="middle" fill="currentColor">
                {Math.round(l.score * 100)}% · {l.parts[0].both.length} lemmas
              </text>
            </g>
          ))}
          {approaches.map((a, i) => (
            <g key={a.id}>
              <circle cx={pos[i][0]} cy={pos[i][1]} r="12" className="fill-blue-500" />
              <text x={pos[i][0]} y={pos[i][1] + 24} fontSize="11" textAnchor="middle" fill="currentColor">{a.name}</text>
            </g>
          ))}
        </svg>
        <div className="flex flex-wrap gap-2">
          {['Shared lemmas', 'Further-back prerequisites', 'Prior art', 'Description'].map((label, n) => (
            <label key={label}>{label}{' '}
              <input type="number" min={0} max={100} value={weights[n]} className="w-14 border bg-transparent"
                onChange={(e) => setWeights(weights.map((w, k) => (k === n ? Math.max(0, Number(e.target.value)) : w)))} />
            </label>
          ))}
        </div>
        {data.textSim === null && <p>Description similarity is off (no embedding service), so the other weights are rescaled.</p>}
        {chosen && (
          <div className="mt-2">
            <strong>{chosen.a.name} and {chosen.b.name}</strong>
            <p>Lemmas: {chosen.parts[0].both.map(code).join(', ') || 'none'}. Prerequisites: {chosen.parts[1].both.map(code).join(', ') || 'none'}. Sources: {chosen.parts[2].both.map(code).join(', ') || 'none'}. Description: {chosen.text === undefined ? 'n/a' : `${Math.round(chosen.text * 100)}%`}.</p>
            <select value={chosen.override ?? ''} onChange={(e) => onRelate(chosen.a.id, chosen.b.id, e.target.value)} className="border bg-transparent">
              <option value="">Use the calculated score</option>
              <option value="same">Essentially the same</option>
              <option value="duality">Related by duality</option>
            </select>
          </div>
        )}
      </details>

      <details open>
        <summary className="font-semibold">Distance to the goal</summary>
        {approaches.map((a) => {
          const ids = [...new Set([...a.nodeIds, ...prerequisites(a.nodeIds)])].filter((i) => i !== a.goalId);
          const counts = [0, 1, 2, 3].map((s) => ids.filter((i) => statusOf(i) === s).length);
          return (
            <div key={a.id} className="mt-1">
              <p>{a.name} → {a.goalId ? code(a.goalId) : 'no goal set'}: {counts.map((c, s) => `${c} ${labels[s]}`).join(', ')}</p>
              <div className="flex h-3">{counts.map((c, s) => <div key={s} className={bars[s]} style={{ flexGrow: c }} />)}</div>
            </div>
          );
        })}
      </details>

      <details>
        <summary className="font-semibold">Who has worked on what</summary>
        <p>P proposed, D developed, C checked, B found a blocker.</p>
        <select onChange={(e) => onFilter(e.target.value ? work.filter((w) => w.actorId === e.target.value).map((w) => w.targetId) : null)} className="border bg-transparent">
          <option value="">Mind map: everyone</option>
          {state.members.map((m) => <option key={m.id} value={m.id}>Mind map: {m.shortName}</option>)}
        </select>
        <div className="overflow-x-auto">
          <table>
            <thead><tr><th />{state.members.map((m) => <th key={m.id} className="px-2">{m.shortName}</th>)}</tr></thead>
            <tbody>
              {state.nodes.map((n) => (
                <tr key={n.id}>
                  <th className="text-left">{n.code}</th>
                  {state.members.map((m) => (
                    <td key={m.id} className="text-center">
                      {[...new Set(work.filter((w) => w.targetId === n.id && w.actorId === m.id).map((w) => MARK[kind(w)]))].join(' ')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <details>
        <summary className="font-semibold">Timeline by approach</summary>
        <p>Green checked, red blocker or stall, blue restart, purple borrowed lemma, grey other. Hover or tap a dot for details.</p>
        <p>{picked}</p>
        {approaches.map((a) => (
          <div key={a.id}>
            <p>{a.name}</p>
            <svg viewBox="0 0 400 16" className="w-full">
              <line x1="0" x2="400" y1="8" y2="8" stroke="currentColor" opacity={0.2} />
              {history.filter((e) => e.targetId === a.id || a.nodeIds.includes(e.targetId)).map((e) => {
                const colour = e.metadata?.status === 'verified' ? 'green' : e.action === 'APPROACH_STALLED' || kind(e) === 'blocker' ? 'red'
                  : e.action === 'APPROACH_RESTARTED' ? 'blue' : e.action === 'LEMMA_BORROWED' ? 'purple' : 'gray';
                const text = `${new Date(e.timestamp).toLocaleString()} · ${who(e.actorId)}: ${e.summary}`;
                return <circle key={e.id} cx={6 + (388 * (Date.parse(e.timestamp) - start)) / span} cy="8" r="5" fill={colour} onClick={() => setPicked(text)}><title>{text}</title></circle>;
              })}
            </svg>
          </div>
        ))}
      </details>
    </div>
  );
}
