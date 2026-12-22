import { useMemo, useRef, useState } from 'react';
import { Plus, Link2, ZoomIn, ZoomOut, RotateCcw, X } from 'lucide-react';
import type { AppStateSnapshot, EdgeRelation, NodeStatus, NodeType, ProofNode } from '../types';
import { api } from '../lib/api';
import { Avatar, statusMeta } from './Avatar';

interface MindMapViewProps {
  state: AppStateSnapshot;
  selectedNodeId: string;
  onSelectNode: (id: string) => void;
  onNotify: (tone: 'info' | 'error' | 'success', msg: string) => void;
}

const EDGE_STYLE: Record<EdgeRelation, { color: string; dash: string }> = {
  depends_on: { color: '#475569', dash: '' },
  supports: { color: '#15803D', dash: '' },
  contradicts: { color: '#BE123C', dash: '5 4' },
  analogy: { color: '#4338CA', dash: '4 4' },
  merged_into: { color: '#1D4ED8', dash: '' },
};

export function MindMapView({ state, selectedNodeId, onSelectNode, onNotify }: MindMapViewProps) {
  const currentUser = state.members.find((m) => m.id === state.currentMemberId) ?? state.members[0];
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | NodeStatus>('all');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');
  const [priorArtFilter, setPriorArtFilter] = useState<'all' | 'linked' | 'unlinked'>('all');
  const [zoom, setZoom] = useState(1);

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [localPositions, setLocalPositions] = useState<Record<string, { x: number; y: number }>>({});

  const [showAddNode, setShowAddNode] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<NodeType>('lemma');
  const [newStatus, setNewStatus] = useState<NodeStatus>('conjectured');
  const [newSignature, setNewSignature] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newPriorArt, setNewPriorArt] = useState('');
  const [newConnectTo, setNewConnectTo] = useState('node-goal');

  const [showAddEdge, setShowAddEdge] = useState(false);
  const [edgeSource, setEdgeSource] = useState('node-helfgott');
  const [edgeTarget, setEdgeTarget] = useState('node-flattening');
  const [edgeRelation, setEdgeRelation] = useState<EdgeRelation>('supports');
  const [edgeLabel, setEdgeLabel] = useState('');

  const filteredNodes = useMemo(() => {
    return state.nodes.filter((n) => {
      if (statusFilter !== 'all' && n.status !== statusFilter) return false;
      if (ownerFilter !== 'all' && n.ownerId !== ownerFilter) return false;
      if (priorArtFilter === 'linked' && n.priorArtRefs.length === 0) return false;
      if (priorArtFilter === 'unlinked' && n.priorArtRefs.length > 0) return false;
      return true;
    });
  }, [state.nodes, statusFilter, ownerFilter, priorArtFilter]);

  const visibleNodeIds = useMemo(() => new Set(filteredNodes.map((n) => n.id)), [filteredNodes]);

  const visibleEdges = useMemo(
    () => state.edges.filter((e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)),
    [state.edges, visibleNodeIds]
  );

  const selectedNode: ProofNode | undefined =
    state.nodes.find((n) => n.id === selectedNodeId) ?? filteredNodes[0] ?? state.nodes[0];

  function getPos(node: ProofNode) {
    return localPositions[node.id] ?? { x: node.x, y: node.y };
  }

  function svgPoint(e: React.PointerEvent) {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const vbW = 1080 / zoom;
    const vbH = 620 / zoom;
    return {
      x: ((e.clientX - rect.left) / rect.width) * vbW,
      y: ((e.clientY - rect.top) / rect.height) * vbH,
    };
  }

  function handlePointerDownNode(e: React.PointerEvent, node: ProofNode) {
    e.stopPropagation();
    onSelectNode(node.id);
    if (!currentUser.permissions.editProofGraph) return;
    const pt = svgPoint(e);
    const pos = getPos(node);
    setDraggingId(node.id);
    setDragOffset({ dx: pt.x - pos.x, dy: pt.y - pos.y });
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!draggingId) return;
    const pt = svgPoint(e);
    const x = Math.max(90, Math.min(990, pt.x - dragOffset.dx));
    const y = Math.max(45, Math.min(575, pt.y - dragOffset.dy));
    setLocalPositions((prev) => ({ ...prev, [draggingId]: { x, y } }));
  }

  async function handlePointerUp() {
    if (!draggingId) return;
    const nodeId = draggingId;
    const pos = localPositions[nodeId];
    setDraggingId(null);
    if (pos) {
      try {
        await api.updateNode(nodeId, { x: Math.round(pos.x), y: Math.round(pos.y) });
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to save node position.');
      }
      setLocalPositions((prev) => {
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });
    }
  }

  async function handleCreateNode(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabel.trim()) return;
    try {
      const refs = newPriorArt
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean);
      const res = await api.createNode({
        label: newLabel.trim(),
        type: newType,
        status: newStatus,
        leanSignature: newSignature.trim(),
        notes: newNotes.trim(),
        priorArtRefs: refs,
        connectToId: newConnectTo || undefined,
        connectRelation: newType === 'dead_end' ? 'contradicts' : 'supports',
      });
      onSelectNode(res.node.id);
      setShowAddNode(false);
      setNewLabel('');
      setNewSignature('');
      setNewNotes('');
      setNewPriorArt('');
      onNotify('success', `Added ${res.node.code} to the shared mind map.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to create node.');
    }
  }

  async function handleCreateEdge(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createEdge({
        source: edgeSource,
        target: edgeTarget,
        relation: edgeRelation,
        label: edgeLabel.trim(),
      });
      setShowAddEdge(false);
      setEdgeLabel('');
      onNotify('success', 'Connected proof subgoals in mind map.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to link nodes.');
    }
  }

  async function handleStatusChange(nextStatus: NodeStatus) {
    if (!selectedNode) return;
    try {
      await api.updateNode(selectedNode.id, { status: nextStatus });
      onNotify('success', `Updated ${selectedNode.code} status to ${nextStatus}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Status update denied.');
    }
  }

  return (
    <div className="space-y-5">
      {/* Filter & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'verified', label: 'Verified' },
                { id: 'conjectured', label: 'Conjectured' },
                { id: 'blocked', label: 'Blocked' },
                { id: 'literature', label: 'Prior Art' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setStatusFilter(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by contributor"
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">All contributors</option>
            {state.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.shortName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by prior art linkage"
            value={priorArtFilter}
            onChange={(e) => setPriorArtFilter(e.target.value as 'all' | 'linked' | 'unlinked')}
            className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">Any prior art link</option>
            <option value="linked">Linked prior art only</option>
            <option value="unlinked">No prior art linked</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowAddEdge(true)}
            disabled={!currentUser.permissions.editProofGraph}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Link2 className="w-3.5 h-3.5" />
            Link Subgoals
          </button>
          <button
            onClick={() => setShowAddNode(true)}
            disabled={!currentUser.permissions.editProofGraph}
            className="px-3.5 py-1.5 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Node
          </button>
        </div>
      </div>

      {/* Main Graph Canvas + Right Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              {filteredNodes.length} nodes · {visibleEdges.length} relations · Drag nodes to reorganize (synced live)
            </span>
            <div className="flex items-center gap-1">
              <button
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.1).toFixed(2))))}
                className="p-1.5 hover:bg-slate-100 rounded text-slate-600"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono tabular-nums px-1.5">{Math.round(zoom * 100)}%</span>
              <button
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
                className="p-1.5 hover:bg-slate-100 rounded text-slate-600"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                aria-label="Reset zoom"
                onClick={() => setZoom(1)}
                className="p-1.5 hover:bg-slate-100 rounded text-slate-600"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="relative bg-[radial-gradient(#dce3ec_1px,transparent_1px)] [background-size:20px_20px] flex-1 min-h-[540px]">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${1080 / zoom} ${620 / zoom}`}
              className="w-full h-full min-h-[540px] select-none"
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
            >
              <defs>
                <marker
                  id="arrow-default"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#64748B" />
                </marker>
                <marker
                  id="arrow-blue"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#1D4ED8" />
                </marker>
              </defs>

              {/* Edges */}
              {visibleEdges.map((edge) => {
                const src = state.nodes.find((n) => n.id === edge.source);
                const tgt = state.nodes.find((n) => n.id === edge.target);
                if (!src || !tgt) return null;
                const s = getPos(src);
                const t = getPos(tgt);
                const dx = t.x - s.x;
                const dy = t.y - s.y;
                const dist = Math.hypot(dx, dy) || 1;
                const startX = s.x + (dx / dist) * 58;
                const startY = s.y + (dy / dist) * 28;
                const endX = t.x - (dx / dist) * 62;
                const endY = t.y - (dy / dist) * 30;
                const midX = (startX + endX) / 2;
                const midY = (startY + endY) / 2;
                const style = EDGE_STYLE[edge.relation];
                return (
                  <g key={edge.id}>
                    <line
                      x1={startX}
                      y1={startY}
                      x2={endX}
                      y2={endY}
                      stroke={style.color}
                      strokeWidth={edge.relation === 'merged_into' ? 2 : 1.35}
                      strokeDasharray={style.dash}
                      strokeOpacity={0.78}
                      markerEnd={
                        edge.relation === 'merged_into' ? 'url(#arrow-blue)' : 'url(#arrow-default)'
                      }
                    />
                    <text
                      x={midX}
                      y={midY - 5}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#475569"
                      className="font-mono"
                    >
                      {edge.label}
                    </text>
                  </g>
                );
              })}

              {/* Nodes */}
              {filteredNodes.map((node) => {
                const pos = getPos(node);
                const meta = statusMeta(node.status);
                const isSelected = selectedNode?.id === node.id;
                const owner = state.members.find((m) => m.id === node.ownerId);
                const shortLabel = node.label.length > 26 ? node.label.slice(0, 25) + '…' : node.label;
                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x - 86}, ${pos.y - 32})`}
                    onPointerDown={(e) => handlePointerDownNode(e, node)}
                    style={{ cursor: currentUser.permissions.editProofGraph ? 'grab' : 'pointer' }}
                  >
                    <rect
                      width="172"
                      height="64"
                      rx="10"
                      fill={isSelected ? meta.fill : '#FFFFFF'}
                      stroke={isSelected ? meta.stroke : '#CBD5E1'}
                      strokeWidth={isSelected ? 2 : 1.2}
                    />
                    <text
                      x="12"
                      y="20"
                      fontSize="10"
                      fontWeight="600"
                      fill="#64748B"
                      className="font-mono"
                    >
                      {node.code} · {owner?.shortName ?? ''}
                    </text>
                    <text
                      x="12"
                      y="38"
                      fontSize="11.5"
                      fontWeight="600"
                      fill="#0F172A"
                    >
                      {shortLabel}
                    </text>
                    <text
                      x="12"
                      y="54"
                      fontSize="10"
                      fontWeight="500"
                      fill={meta.stroke}
                    >
                      {meta.glyph} {meta.label} · {node.type.replace('_', ' ')}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="px-4 py-2.5 border-t border-slate-100 flex flex-wrap items-center gap-5 text-[11px] text-slate-600">
            <span className="text-emerald-700 font-medium">✓ Verified</span>
            <span className="text-amber-700 font-medium">◇ Conjectured</span>
            <span className="text-rose-700 font-medium">✕ Blocked / Dead end</span>
            <span className="text-indigo-700 font-medium">§ Prior art</span>
            <span className="text-slate-400">Dashed line: analogy / contradiction</span>
          </div>
        </div>

        {/* Selected Node Inspector */}
        <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          {selectedNode ? (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-mono font-medium text-slate-700">{selectedNode.code}</span>
                  <span className={statusMeta(selectedNode.status).textClass + ' font-medium'}>
                    {statusMeta(selectedNode.status).glyph} {statusMeta(selectedNode.status).label}
                  </span>
                </div>
                <h2 className="text-lg font-semibold text-slate-900 leading-snug">
                  {selectedNode.label}
                </h2>
                <div className="flex items-center gap-2 pt-1 text-xs text-slate-600">
                  {(() => {
                    const owner = state.members.find((m) => m.id === selectedNode.ownerId);
                    if (!owner) return null;
                    return (
                      <>
                        <Avatar src={owner.avatarUrl} name={owner.name} size="xs" />
                        <span>{owner.name}</span>
                        <span aria-hidden="true">·</span>
                        <span>{selectedNode.type.replace('_', ' ')}</span>
                      </>
                    );
                  })()}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-600">Lean 4 Statement / Anchor</div>
                <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words">
                  {selectedNode.leanSignature}
                </pre>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-600">Notes</div>
                <p className="text-xs leading-relaxed text-slate-700">{selectedNode.notes}</p>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-600">
                  Linked Prior Art ({selectedNode.priorArtRefs.length})
                </div>
                {selectedNode.priorArtRefs.length > 0 ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-blue-700">
                    {selectedNode.priorArtRefs.map((ref) => (
                      <span key={ref}>{ref}</span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No literature references linked yet.</p>
                )}
              </div>

              <div className="space-y-2 pt-3 border-t border-slate-100">
                <div className="text-xs font-medium text-slate-600">Update Proof Status</div>
                <div className="grid grid-cols-2 gap-2">
                  {(['verified', 'conjectured', 'blocked', 'literature'] as NodeStatus[]).map(
                    (st) => {
                      const active = selectedNode.status === st;
                      const m = statusMeta(st);
                      return (
                        <button
                          key={st}
                          disabled={!currentUser.permissions.editProofGraph || active}
                          onClick={() => handleStatusChange(st)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 disabled:opacity-40'
                          }`}
                        >
                          {m.glyph} {m.label}
                        </button>
                      );
                    }
                  )}
                </div>
                {!currentUser.permissions.mergeToMainGoal && (
                  <p className="text-[11px] text-slate-500">
                    Marking a node Verified requires PI or Senior Formalizer RBAC privileges.
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">Select a node on the canvas to inspect details.</p>
          )}
        </aside>
      </div>

      {/* Add Node Modal */}
      {showAddNode && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Add Mind Map Node</h3>
              <button
                aria-label="Close modal"
                onClick={() => setShowAddNode(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateNode} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                <input
                  required
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="e.g., Centralizer Fiber Cardinality Lemma"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as NodeType)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="lemma">Lemma</option>
                    <option value="conjecture">Conjecture</option>
                    <option value="construction">Construction</option>
                    <option value="dead_end">Dead end</option>
                    <option value="prior_art">Prior art</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as NodeStatus)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="conjectured">Conjectured</option>
                    <option value="blocked">Blocked</option>
                    <option value="literature">Prior Art</option>
                    <option value="verified">Verified</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Connect to</label>
                <select
                  value={newConnectTo}
                  onChange={(e) => setNewConnectTo(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">No initial edge</option>
                  {state.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.code} — {n.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Lean 4 Signature (optional)
                </label>
                <input
                  value={newSignature}
                  onChange={(e) => setNewSignature(e.target.value)}
                  placeholder="lemma centralizer_bound ..."
                  className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Prior Art Refs (comma-separated)
                </label>
                <input
                  value={newPriorArt}
                  onChange={(e) => setNewPriorArt(e.target.value)}
                  placeholder="arXiv:math/0509075, MR2415383"
                  className="w-full px-3 py-2 font-mono text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddNode(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  Create Node
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link Nodes Modal */}
      {showAddEdge && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Link Proof Subgoals</h3>
              <button
                aria-label="Close modal"
                onClick={() => setShowAddEdge(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateEdge} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">From Node</label>
                <select
                  value={edgeSource}
                  onChange={(e) => setEdgeSource(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {state.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.code} — {n.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">To Node</label>
                <select
                  value={edgeTarget}
                  onChange={(e) => setEdgeTarget(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {state.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.code} — {n.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Relation</label>
                <select
                  value={edgeRelation}
                  onChange={(e) => setEdgeRelation(e.target.value as EdgeRelation)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="depends_on">depends on</option>
                  <option value="supports">supports</option>
                  <option value="merged_into">merged into</option>
                  <option value="analogy">analogy</option>
                  <option value="contradicts">contradicts</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Short Label</label>
                <input
                  value={edgeLabel}
                  onChange={(e) => setEdgeLabel(e.target.value)}
                  placeholder="e.g., trace reduction"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddEdge(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  Create Link
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
