import { useEffect, useMemo, useState } from 'react';
import { Search, AlertTriangle } from 'lucide-react';
import type { AppStateSnapshot, VectorCluster, VectorDoc, VectorSource } from '../types';
import { api } from '../lib/api';

interface VectorSpaceViewProps {
  state: AppStateSnapshot;
  initialQuery?: string;
  onJumpToNode: (nodeId: string) => void;
}

const CLUSTER_COLOR: Record<VectorCluster, string> = {
  'Spectral Theory': '#1D4ED8',
  'Group Representation': '#0F766E',
  'Lean 4 / Mathlib': '#4338CA',
  'Arithmetic Geometry': '#B45309',
  'Additive Combinatorics': '#BE123C',
};

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

function heatColor(score: number): string {
  // Crisp discrete blue ramp calibrated for scientific heatmaps
  if (score >= 0.88) return '#1E3A8A';
  if (score >= 0.72) return '#1D4ED8';
  if (score >= 0.56) return '#3B82F6';
  if (score >= 0.40) return '#93C5FD';
  if (score >= 0.25) return '#DBEAFE';
  return '#F1F5F9';
}

export function VectorSpaceView({ state, initialQuery, onJumpToNode }: VectorSpaceViewProps) {
  const [viewMode, setViewMode] = useState<'projection' | 'heatmap'>('projection');
  const [projection, setProjection] = useState<'umap' | 'tsne'>('umap');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | VectorSource>('ALL');
  const [queryText, setQueryText] = useState(
    initialQuery || 'L2 flattening convolution norm spectral gap SL2'
  );
  const [searchResults, setSearchResults] = useState<Array<{ doc: VectorDoc; similarity: number }>>([]);
  const [gapWarning, setGapWarning] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string>('vec-01');
  const [hoverCell, setHoverCell] = useState<{ a: VectorDoc; b: VectorDoc; sim: number } | null>(null);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null);

  async function executeSearch(q: string, src = sourceFilter) {
    if (!q.trim()) return;
    try {
      const res = await api.searchVectors(q.trim(), src);
      setSearchResults(res.results);
      setGapWarning(res.gapWarning);
      if (res.results[0]) {
        setSelectedDocId(res.results[0].doc.id);
      }
    } catch {
      // Keep previous overlay on transient failure
    }
  }

  useEffect(() => {
    void executeSearch(queryText, sourceFilter);
  }, [sourceFilter]);

  useEffect(() => {
    if (initialQuery) {
      setQueryText(initialQuery);
      void executeSearch(initialQuery, sourceFilter);
    }
  }, [initialQuery]);

  const visibleDocs = useMemo(
    () =>
      state.vectorDocs.filter((d) =>
        sourceFilter === 'ALL' ? true : d.source === sourceFilter
      ),
    [state.vectorDocs, sourceFilter]
  );

  const selectedDoc = state.vectorDocs.find((d) => d.id === selectedDocId) ?? visibleDocs[0];
  const top5 = searchResults.slice(0, 5);
  const top5Ids = new Set(top5.map((r) => r.doc.id));

  // Weighted query overlay point in 2D space
  const queryPoint = useMemo(() => {
    if (top5.length === 0) return null;
    let wx = 0;
    let wy = 0;
    let wSum = 0;
    for (const r of top5) {
      const px = projection === 'umap' ? r.doc.umapX : r.doc.tsneX;
      const py = projection === 'umap' ? r.doc.umapY : r.doc.tsneY;
      const w = Math.max(0.05, r.similarity ** 2);
      wx += px * w;
      wy += py * w;
      wSum += w;
    }
    return { x: wx / wSum, y: wy / wSum };
  }, [top5, projection]);

  const heatmapDocs = useMemo(() => visibleDocs.slice(0, 12), [visibleDocs]);

  const clusterCentroids = useMemo(() => {
    const groups = new Map<VectorCluster, Array<{ x: number; y: number }>>();
    for (const d of visibleDocs) {
      const arr = groups.get(d.cluster) ?? [];
      arr.push({
        x: projection === 'umap' ? d.umapX : d.tsneX,
        y: projection === 'umap' ? d.umapY : d.tsneY,
      });
      groups.set(d.cluster, arr);
    }
    return Array.from(groups.entries()).map(([cluster, pts]) => ({
      cluster,
      x: pts.reduce((a, p) => a + p.x, 0) / pts.length,
      y: pts.reduce((a, p) => a + p.y, 0) / pts.length,
    }));
  }, [visibleDocs, projection]);

  return (
    <div className="space-y-5">
      {/* Control Ribbon */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              onClick={() => setViewMode('projection')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'projection'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              2D Cluster Projection
            </button>
            
          </div>

          {viewMode === 'projection' && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                onClick={() => setProjection('umap')}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors ${
                  projection === 'umap'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                UMAP
              </button>
              <button
                onClick={() => setProjection('tsne')}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors ${
                  projection === 'tsne'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                t-SNE
              </button>
            </div>
          )}

          <select
            aria-label="Filter corpus source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'ALL' | VectorSource)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="ALL">All databases ({state.vectorDocs.length})</option>
            <option value="Mathlib">Mathlib</option>
            <option value="arXiv">arXiv</option>
            <option value="zbMATH">zbMATH</option>
            <option value="MathSciNet">MathSciNet</option>
            <option value="Project">Active project</option>
          </select>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeSearch(queryText, sourceFilter);
          }}
          className="flex items-center gap-2 w-full lg:w-[400px]"
        >
          <input
            type="text"
            aria-label="Vector retrieval overlay query"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Overlay query onto embedding space…"
            className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
          <button
            type="submit"
            className="px-3.5 py-1.5 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            Project Query
          </button>
        </form>
      </div>

      {gapWarning && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{gapWarning}</span>
        </div>
      )}

      {/* Main Visualization + Side Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          {viewMode === 'projection' ? (
            <>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  {projection.toUpperCase()} semantic embedding manifold · 12-axis concept basis
                </span>
                <span className="font-mono tabular-nums">
                  {cursorCoords
                    ? `x: ${cursorCoords.x.toFixed(2)}  y: ${cursorCoords.y.toFixed(2)}`
                    : 'Hover canvas for coordinates'}
                </span>
              </div>

              <svg
                viewBox="0 0 760 440"
                className="w-full h-[440px] bg-slate-50/70 rounded-lg border border-slate-100 cursor-crosshair"
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setCursorCoords({
                    x: (e.clientX - rect.left) / rect.width,
                    y: (e.clientY - rect.top) / rect.height,
                  });
                }}
                onMouseLeave={() => setCursorCoords(null)}
              >
                {/* Subtle coordinate grid */}
                {[1, 2, 3, 4].map((i) => (
                  <g key={i}>
                    <line
                      x1={(760 * i) / 5}
                      y1={0}
                      x2={(760 * i) / 5}
                      y2={440}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                    />
                    <line
                      x1={0}
                      y1={(440 * i) / 5}
                      x2={760}
                      y2={(440 * i) / 5}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                    />
                  </g>
                ))}

                {/* Cluster centroid halos */}
                {clusterCentroids.map((c) => {
                  const cx = c.x * 680 + 40;
                  const cy = c.y * 360 + 40;
                  return (
                    <g key={c.cluster}>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={68}
                        fill={CLUSTER_COLOR[c.cluster]}
                        fillOpacity={0.045}
                        stroke={CLUSTER_COLOR[c.cluster]}
                        strokeOpacity={0.18}
                        strokeDasharray="3 4"
                      />
                      <text
                        x={cx}
                        y={cy - 54}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="600"
                        fill={CLUSTER_COLOR[c.cluster]}
                        opacity={0.78}
                      >
                        {c.cluster}
                      </text>
                    </g>
                  );
                })}

                {/* Query-to-premise retrieval overlay lines */}
                {queryPoint &&
                  top5.map((r) => {
                    const qx = queryPoint.x * 680 + 40;
                    const qy = queryPoint.y * 360 + 40;
                    const px = (projection === 'umap' ? r.doc.umapX : r.doc.tsneX) * 680 + 40;
                    const py = (projection === 'umap' ? r.doc.umapY : r.doc.tsneY) * 360 + 40;
                    return (
                      <g key={`link-${r.doc.id}`}>
                        <line
                          x1={qx}
                          y1={qy}
                          x2={px}
                          y2={py}
                          stroke="#1D4ED8"
                          strokeOpacity={0.45}
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                        />
                      </g>
                    );
                  })}

                {/* Embedded Documents */}
                {visibleDocs.map((d) => {
                  const px = (projection === 'umap' ? d.umapX : d.tsneX) * 680 + 40;
                  const py = (projection === 'umap' ? d.umapY : d.tsneY) * 360 + 40;
                  const isTop = top5Ids.has(d.id);
                  const isSelected = selectedDoc?.id === d.id;
                  const color = CLUSTER_COLOR[d.cluster];
                  return (
                    <g
                      key={d.id}
                      onClick={() => setSelectedDocId(d.id)}
                      className="cursor-pointer"
                    >
                      {isTop && (
                        <circle
                          cx={px}
                          cy={py}
                          r={13}
                          fill="none"
                          stroke="#1D4ED8"
                          strokeWidth={1.5}
                          strokeOpacity={0.45}
                        />
                      )}
                      <circle
                        cx={px}
                        cy={py}
                        r={isSelected ? 8.5 : isTop ? 7 : 5.5}
                        fill={color}
                        stroke="#FFFFFF"
                        strokeWidth={2}
                      />
                      {(isSelected || isTop) && (
                        <text
                          x={px}
                          y={py + 19}
                          textAnchor="middle"
                          fontSize="9.5"
                          fill="#1E293B"
                          className="font-mono"
                        >
                          {d.refId.length > 22 ? d.refId.slice(0, 21) + '…' : d.refId}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Query Crosshair Star */}
                {queryPoint && (
                  <g
                    transform={`translate(${queryPoint.x * 680 + 40}, ${queryPoint.y * 360 + 40})`}
                  >
                    <circle r={11} fill="#0F172A" fillOpacity={0.12} />
                    <path d="M -8 0 L 8 0 M 0 -8 L 0 8" stroke="#0F172A" strokeWidth={2.2} />
                    <text
                      y={-14}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#0F172A"
                      className="font-mono"
                    >
                      QUERY
                    </text>
                  </g>
                )}
              </svg>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-600">
                {Object.entries(CLUSTER_COLOR).map(([cluster, hex]) => (
                  <span key={cluster} className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{ backgroundColor: hex }}
                    />
                    {cluster}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>Pairwise Cosine Similarity Matrix ({heatmapDocs.length} × {heatmapDocs.length})</span>
                <span className="font-mono tabular-nums">
                  {hoverCell
                    ? `${hoverCell.a.refId} × ${hoverCell.b.refId} = ${hoverCell.sim.toFixed(3)}`
                    : 'Hover any cell to inspect score'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <div className="inline-grid gap-[2px]" style={{ gridTemplateColumns: `140px repeat(${heatmapDocs.length}, 36px)` }}>
                  <div />
                  {heatmapDocs.map((d) => (
                    <div
                      key={`col-${d.id}`}
                      className="text-[9px] font-mono text-slate-500 text-center pb-1 truncate"
                      title={d.refId}
                    >
                      {d.refId.replace(/^(Mathlib\.|Sequent\/)/, '').slice(0, 6)}
                    </div>
                  ))}
                  {heatmapDocs.map((row) => (
                    <div key={`row-wrap-${row.id}`} className="contents">
                      <div
                        className="text-[10px] font-mono text-slate-700 pr-2 flex items-center justify-end truncate"
                        title={row.title}
                      >
                        {row.refId.replace(/^(Mathlib\.|Sequent\/)/, '').slice(0, 20)}
                      </div>
                      {heatmapDocs.map((col) => {
                        const sim = cosine(row.embedding, col.embedding);
                        return (
                          <button
                            key={`${row.id}-${col.id}`}
                            onMouseEnter={() => setHoverCell({ a: row, b: col, sim })}
                            onClick={() => setSelectedDocId(row.id)}
                            title={`${row.refId} × ${col.refId}: ${sim.toFixed(3)}`}
                            className="w-[36px] h-[30px] rounded-[3px] text-[9px] font-mono tabular-nums flex items-center justify-center transition-opacity hover:opacity-85"
                            style={{
                              backgroundColor: heatColor(sim),
                              color: sim >= 0.56 ? '#FFFFFF' : '#334155',
                            }}
                          >
                            {sim.toFixed(2).slice(1)}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3 text-[11px] text-slate-600 pt-1">
                <span>0.00</span>
                <div className="flex items-center gap-0.5">
                  {[0.1, 0.3, 0.45, 0.62, 0.78, 0.94].map((v) => (
                    <span
                      key={v}
                      className="w-7 h-3 inline-block rounded-[2px]"
                      style={{ backgroundColor: heatColor(v) }}
                    />
                  ))}
                </div>
                <span>1.00 cosine similarity</span>
              </div>
            </div>
          )}
        </div>

        {/* Side Retrieval Inspector */}
        <aside className="xl:col-span-4 space-y-5">
          {selectedDoc && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-mono text-blue-700">{selectedDoc.refId}</span>
                <span>{selectedDoc.source} · {selectedDoc.year}</span>
              </div>
              <h2 className="text-base font-semibold text-slate-900 leading-snug">
                {selectedDoc.title}
              </h2>
              <p className="text-xs text-slate-500">
                {selectedDoc.authors} · {selectedDoc.cluster}
              </p>
              <p className="text-xs leading-relaxed text-slate-700">{selectedDoc.snippet}</p>
              <pre className="p-2.5 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] whitespace-pre-wrap break-words">
                {selectedDoc.leanOrTex}
              </pre>
              {selectedDoc.linkedNodeId && (
                <button
                  onClick={() => onJumpToNode(selectedDoc.linkedNodeId!)}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  Open linked node in mind map
                </button>
              )}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Top Retrieved Premise Matches
            </h3>
            <div className="divide-y divide-slate-100">
              {top5.map((r) => (
                <button
                  key={r.doc.id}
                  onClick={() => setSelectedDocId(r.doc.id)}
                  className="w-full py-2.5 text-left hover:bg-slate-50 -mx-2 px-2 rounded transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-blue-700 truncate">{r.doc.refId}</span>
                    <span className="font-mono text-slate-600 tabular-nums shrink-0">
                      {r.similarity.toFixed(3)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-800 truncate mt-0.5">{r.doc.title}</div>
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
