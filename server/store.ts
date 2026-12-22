import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActiveProject,
  AuditEntry,
  ChatMessage,
  Member,
  ProofEdge,
  ProofNode,
  PublishJob,
  VectorDoc,
  WorkspaceSnapshot,
} from '../src/types';

export interface ServerStoreData {
  activeProject: ActiveProject;
  members: Member[];
  workspaces: Record<string, WorkspaceSnapshot>;
  nodes: ProofNode[];
  edges: ProofEdge[];
  vectorDocs: VectorDoc[];
  approaches?: import('../src/types').Approach[];
  relations?: import('../src/types').Relation[];
  sources?: import('../src/types').PriorSource[];
  messages: ChatMessage[];
  auditLog: AuditEntry[];
  publishJobs: PublishJob[];
}

export const GENESIS_HASH =
  '0000000000000000000000000000000000000000000000000000000000000000';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

export function computeAuditHash(entry: Omit<AuditEntry, 'entryHash'>): string {
  const canonical = JSON.stringify({
    seq: entry.seq,
    id: entry.id,
    timestamp: entry.timestamp,
    actorId: entry.actorId,
    actorType: entry.actorType,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    summary: entry.summary,
    metadata: entry.metadata ?? {},
    prevHash: entry.prevHash,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function normalizeVector(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(4)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// 12 semantic concept axes for deterministic cosine retrieval & heatmap analysis:
// [0] spectral-gap, [1] cayley-graphs, [2] psl2-group, [3] representation-theory,
// [4] lean4-mathlib, [5] expander-mixing, [6] product-theorem, [7] l2-flattening,
// [8] character-bounds, [9] markov-random-walk, [10] arithmetic-lifting, [11] additive-comb
const CONCEPT_KEYWORDS: Array<{ axis: number; terms: string[] }> = [
  { axis: 0, terms: ['spectral', 'eigenvalue', 'gap', 'cheeger', 'laplacian', 'ramanujan', 'lambda'] },
  { axis: 1, terms: ['cayley', 'generator', 'symmetric', 'degree', 'graph', 'girth', 'expander'] },
  { axis: 2, terms: ['psl', 'sl2', 'sl_2', 'mod p', 'prime', 'projective', 'linear', 'finite field', 'f_p'] },
  { axis: 3, terms: ['representation', 'quasirandom', 'frobenius', 'gowers', 'irreducible', 'dimension', 'module'] },
  { axis: 4, terms: ['lean', 'mathlib', 'formal', 'tactic', 'finset', 'matrix', 'zmod', 'simp', 'linarith', 'norm_num'] },
  { axis: 5, terms: ['mixing', 'edge', 'cut', 'conductance', 'isoperimetric', 'boundary'] },
  { axis: 6, terms: ['product', 'helfgott', 'growth', 'triple', 'diameter', 'bourgain', 'gamburd'] },
  { axis: 7, terms: ['flattening', 'convolution', 'l2', 'cauchy', 'schwarz', 'entropy', 'renyi', 'norm'] },
  { axis: 8, terms: ['character', 'trace', 'schur', 'orthogonality', 'class function', 'fourier'] },
  { axis: 9, terms: ['walk', 'markov', 'mixing time', 'stationary', 'transition', 'lazy', 'escape'] },
  { axis: 10, terms: ['lift', 'selberg', 'automorphic', 'hecke', 'modular', 'hyperbolic', 'sarnak'] },
  { axis: 11, terms: ['additive', 'balog', 'szemeredi', 'plunnecke', 'energy', 'sumset', 'doubling'] },
];

export function encodeQueryToVector(query: string): number[] {
  const lower = query.toLowerCase();
  const vec = new Array(12).fill(0.06);
  for (const { axis, terms } of CONCEPT_KEYWORDS) {
    let hits = 0;
    for (const term of terms) {
      if (lower.includes(term)) hits += 1;
    }
    if (hits > 0) {
      vec[axis] += 0.55 + Math.min(hits, 4) * 0.28;
    }
  }
  // Subtle lexical character hashing signal so arbitrary unseen queries still spread cleanly
  const hash = crypto.createHash('sha256').update(lower).digest();
  for (let i = 0; i < 12; i++) {
    vec[i] += (hash[i] / 255) * 0.12;
  }
  return normalizeVector(vec);
}

function buildSeedAuditLog(): AuditEntry[] {
  const raw: Array<Omit<AuditEntry, 'seq' | 'prevHash' | 'entryHash'>> = [
    {
      id: 'aud-001',
      timestamp: '2026-12-16T09:14:22Z',
      actorId: 'elena',
      actorType: 'human',
      action: 'PROJECT_LOCK_ACQUIRED',
      targetType: 'project_lock',
      targetId: 'PRJ-001',
      summary: 'Acquired platform-wide single-project lock for Uniform Spectral Gap Bounds over PSL(2, p).',
      metadata: { lockMode: 'EXCLUSIVE', mathlibCommit: '8f3e21b' },
    },
    {
      id: 'aud-002',
      timestamp: '2026-12-16T10:02:11Z',
      actorId: 'agent-rag',
      actorType: 'agent',
      action: 'RAG_CORPUS_INDEXED',
      targetType: 'rag_query',
      targetId: 'vec-index-v4',
      summary: 'Indexed Mathlib spectral graph modules alongside arXiv, zbMATH, and MathSciNet prior-art citations.',
      metadata: { documents: 20, embeddingDim: 12 },
    },
    {
      id: 'aud-003',
      timestamp: '2026-12-17T14:28:40Z',
      actorId: 'amara',
      actorType: 'human',
      action: 'LEMMA_STAGED',
      targetType: 'proof_node',
      targetId: 'node-frobenius',
      summary: 'Staged lower bound on minimal nontrivial irreducible representation degree d(PSL(2, p)) >= (p-1)/2.',
      metadata: { branch: 'ws/amara/frobenius-gap' },
    },
    {
      id: 'aud-004',
      timestamp: '2026-12-18T11:15:09Z',
      actorId: 'kenji',
      actorType: 'human',
      action: 'FORMAL_VERIFICATION_PASS',
      targetType: 'proof_node',
      targetId: 'node-mixing-lemma',
      summary: 'Verified Lean 4 proof of ExpanderMixing.edge_discrepancy_le with zero sorry obligations.',
      metadata: { leanVersion: 'v4.14.0', lines: 84 },
    },
    {
      id: 'aud-005',
      timestamp: '2026-12-19T08:42:53Z',
      actorId: 'amara',
      actorType: 'human',
      action: 'DEAD_END_RECORDED',
      targetType: 'proof_node',
      targetId: 'node-deadend-cheeger',
      summary: 'Marked direct elementary Cheeger conductance route as blocked for non-symmetric S = {a, b}.',
      metadata: { reason: 'Constant degrades as O(1/log p)' },
    },
    {
      id: 'aud-006',
      timestamp: '2026-12-19T16:07:35Z',
      actorId: 'agent-rag',
      actorType: 'agent',
      action: 'ANALOGY_SURFACED',
      targetType: 'rag_query',
      targetId: 'node-flattening',
      summary: 'Surfaced Bourgain–Gamburd L2-flattening bridge connecting product theorem to high-multiplicity spectrum.',
      metadata: { topScore: 0.91 },
    },
    {
      id: 'aud-007',
      timestamp: '2026-12-20T07:55:18Z',
      actorId: 'kenji',
      actorType: 'human',
      action: 'SESSION_SNAPSHOT_QUEUED',
      targetType: 'publish_job',
      targetId: 'pub-001',
      summary: 'Automated work session snapshot staged for GitHub PR formal/session/kenji-2026-12-20.',
      metadata: { pipeline: 'session_snapshot', filesChanged: 3 },
    },
    {
      id: 'aud-008',
      timestamp: '2026-12-20T12:30:04Z',
      actorId: 'elena',
      actorType: 'human',
      action: 'RELEASE_GATE_OPENED',
      targetType: 'publish_job',
      targetId: 'pub-002',
      summary: 'Drafted Milestone 2 status summary for OSF Preprint & GitHub Release awaiting PI human approval.',
      metadata: { pipeline: 'status_summary', approvalRequired: true },
    },
  ];

  let prevHash = GENESIS_HASH;
  return raw.map((item, idx) => {
    const seq = idx + 1;
    const partial = { ...item, seq, prevHash };
    const entryHash = computeAuditHash(partial);
    prevHash = entryHash;
    return { ...partial, entryHash };
  });
}

function createInitialSeed(): ServerStoreData {
  const members: Member[] = [
    {
      id: 'elena',
      name: 'Dr. Elena Rostova',
      shortName: 'E. Rostova',
      title: 'Principal Investigator · Spectral Geometry',
      institution: 'ETH Zürich',
      role: 'pi',
      roleLabel: 'Principal Investigator',
      orcid: '0000-0002-4189-3104',
      email: 'e.rostova@sequent-math.org',
      avatarUrl: '/src/assets/images/avatar_elena_rostova_1797812652216.jpg',
      accentHex: '#1D4ED8',
      specialty: 'Automorphic forms & Selberg spectral bounds',
      permissions: {
        editOwnWorkspace: true,
        stageContribution: true,
        editProofGraph: true,
        mergeToMainGoal: true,
        approvePublicRelease: true,
        triggerSessionSnapshot: true,
        manageProjectLock: true,
        viewAuditLog: true,
        postMessages: true,
      },
    },
    {
      id: 'kenji',
      name: 'Prof. Kenji Takahashi',
      shortName: 'K. Takahashi',
      title: 'Senior Formalizer · Lean 4 & Mathlib',
      institution: 'University of Tokyo',
      role: 'formalizer',
      roleLabel: 'Senior Formalizer',
      orcid: '0000-0003-7712-9045',
      email: 'k.takahashi@sequent-math.org',
      avatarUrl: '/src/assets/images/avatar_kenji_takahashi_1797812652213.jpg',
      accentHex: '#0F766E',
      specialty: 'Dependent type theory & finite group formalization',
      permissions: {
        editOwnWorkspace: true,
        stageContribution: true,
        editProofGraph: true,
        mergeToMainGoal: true,
        approvePublicRelease: false,
        triggerSessionSnapshot: true,
        manageProjectLock: false,
        viewAuditLog: true,
        postMessages: true,
      },
    },
    {
      id: 'amara',
      name: 'Dr. Amara Okafor',
      shortName: 'A. Okafor',
      title: 'Analytic Researcher · Additive Combinatorics',
      institution: 'University of Oxford',
      role: 'researcher',
      roleLabel: 'Researcher',
      orcid: '0000-0001-8834-6217',
      email: 'a.okafor@sequent-math.org',
      avatarUrl: '/src/assets/images/avatar_amara_okafor_1797812651065.jpg',
      accentHex: '#B45309',
      specialty: 'Non-abelian growth & quasirandom group convolution',
      permissions: {
        editOwnWorkspace: true,
        stageContribution: true,
        editProofGraph: true,
        mergeToMainGoal: false,
        approvePublicRelease: false,
        triggerSessionSnapshot: true,
        manageProjectLock: false,
        viewAuditLog: true,
        postMessages: true,
      },
    },
    {
      id: 'tomas',
      name: 'Dr. Tomas Novak',
      shortName: 'T. Novak',
      title: 'External Audit Reviewer · Group Theory',
      institution: 'Charles University',
      role: 'reviewer',
      roleLabel: 'Audit Reviewer',
      orcid: '0000-0002-6501-4490',
      email: 't.novak@sequent-math.org',
      avatarUrl: '/src/assets/images/avatar_tomas_novak_1797812652223.jpg',
      accentHex: '#475569',
      specialty: 'Independent proof verification & citation auditing',
      permissions: {
        editOwnWorkspace: false,
        stageContribution: false,
        editProofGraph: false,
        mergeToMainGoal: false,
        approvePublicRelease: false,
        triggerSessionSnapshot: false,
        manageProjectLock: false,
        viewAuditLog: true,
        postMessages: true,
      },
    },
  ];

  const activeProject: ActiveProject = {
    id: 'PRJ-001',
    code: 'SEQ-2026-01',
    title: 'Uniform Spectral Gap Bounds for Expander Cayley Graphs over PSL(2, p)',
    shortTitle: 'PSL(2, p) Spectral Gap',
    problemStatement:
      'Construct a fully formalized, human-verified Lean 4 proof establishing an explicit uniform spectral gap ε > 0 for symmetric Cayley graphs Cay(PSL(2, p), S) across all primes p ≥ 5 with fixed non-abelian generating sets S ⊂ SL(2, ℤ) of girth ≥ c log p.',
    targetBound: 'λ₁(Cay(PSL(2, p), S)) ≤ d − ε₀, with explicit ε₀ = 10⁻⁴ for p ≥ 5',
    lockStatus: 'LOCKED',
    lockedAt: '2026-12-16T09:14:22Z',
    lockedById: 'elena',
    leanVersion: 'v4.14.0',
    mathlibCommit: '8f3e21b4c09a',
    githubRepo: 'sequent-commons/psl2p-spectral-gap',
    defaultBranch: 'main',
    osfNodeId: 'osf.io/9k4m2',
    zenodoConceptDoi: '10.5281/zenodo.14089231',
    figshareCollectionId: 'fg-7291048',
    milestoneLabel: 'Milestone 2 · L² Flattening Bridge',
    targetDate: '2027-02-15',
  };

  const nodes: ProofNode[] = [
    {
      id: 'node-goal',
      code: 'THM-0',
      label: 'Uniform Spectral Gap of Cay(PSL(2, p), S)',
      type: 'goal',
      status: 'conjectured',
      ownerId: 'elena',
      x: 520,
      y: 78,
      leanSignature: 'theorem uniform_spectral_gap (p : ℕ) [Fact p.Prime] (hp : 5 ≤ p) (S : Finset (PSL2 p)) : λ₁ (cayley S) ≤ S.card - ε₀',
      notes: 'Root shared target theorem. Requires combining the L²-flattening step, Frobenius quasirandomness multiplicity bound, and explicit girth-based escape from proper subgroups.',
      priorArtRefs: ['arXiv:math/0606435', 'Zbl 1168.05031'],
      createdAt: '2026-12-16T09:20:00Z',
      updatedAt: '2026-12-20T11:10:00Z',
    },
    {
      id: 'node-frobenius',
      code: 'LEM-1',
      label: 'Frobenius Irrep Degree ≥ (p−1)/2',
      type: 'lemma',
      status: 'verified',
      ownerId: 'amara',
      x: 200,
      y: 230,
      leanSignature: 'lemma frobenius_min_degree (p : ℕ) [Fact p.Prime] (ρ : Irrep (PSL2 p)) (h : ρ ≠ 1) : (p - 1) / 2 ≤ dim ρ',
      notes: 'Classical bound on minimal nontrivial complex representation degree of PSL(2, p). Gives automatic multiplicity amplification for every nontrivial eigenvalue.',
      priorArtRefs: ['Mathlib.RepresentationTheory.Basic', 'MR2371376'],
      createdAt: '2026-12-17T14:28:40Z',
      updatedAt: '2026-12-18T09:00:00Z',
    },
    {
      id: 'node-flattening',
      code: 'CONJ-2',
      label: 'Bourgain–Gamburd L²-Flattening Step',
      type: 'conjecture',
      status: 'conjectured',
      ownerId: 'elena',
      x: 520,
      y: 230,
      leanSignature: 'theorem l2_flattening (μ : ProbMeasure G) (hδ : μ.l2_norm ≤ |G|^(-δ)) : (μ ∗ μ).l2_norm ≤ |G|^(-γ) * μ.l2_norm',
      notes: 'Core analytic bottleneck. Reduces convolution L² norm strictly below trivial threshold whenever measure avoids proper subgroups.',
      priorArtRefs: ['arXiv:math/0606435', 'Zbl 1173.11011'],
      createdAt: '2026-12-17T16:12:00Z',
      updatedAt: '2026-12-20T09:40:00Z',
    },
    {
      id: 'node-girth',
      code: 'LEM-3',
      label: 'High Girth Escape from Subgroups',
      type: 'lemma',
      status: 'verified',
      ownerId: 'kenji',
      x: 840,
      y: 230,
      leanSignature: 'lemma escape_from_proper_subgroup (H : Subgroup (PSL2 p)) (hH : H ≠ ⊤) (l : ℕ) (hl : l ≤ c * Real.log p) : μ^l H ≤ p^(-η)',
      notes: 'Non-concentration bound for short random walks inside Borel, Cartan, or dihedral subgroups using ping-pong height estimate in SL(2, ℤ).',
      priorArtRefs: ['arXiv:0809.3982', 'Mathlib.GroupTheory.Subgroup.Basic'],
      createdAt: '2026-12-18T08:05:00Z',
      updatedAt: '2026-12-19T14:22:00Z',
    },
    {
      id: 'node-mixing-lemma',
      code: 'LEM-4',
      label: 'Expander Mixing Discrepancy Bound',
      type: 'lemma',
      status: 'verified',
      ownerId: 'kenji',
      x: 170,
      y: 390,
      leanSignature: 'theorem edge_discrepancy_le {G : SimpleGraph V} (hreg : G.IsRegularOfDegree d) (A B : Finset V) : |e(A,B) - d*|A|*|B|/|V|| ≤ λ₁ * √(|A|*|B|)',
      notes: 'Completely formalized in Lean 4 with zero sorry statements. Clean inner-product proof via Cauchy–Schwarz on orthogonal complement of 1.',
      priorArtRefs: ['Mathlib.Analysis.InnerProductSpace.Spectrum'],
      createdAt: '2026-12-17T10:15:00Z',
      updatedAt: '2026-12-18T11:15:09Z',
    },
    {
      id: 'node-helfgott',
      code: 'LEM-5',
      label: 'Helfgott Triple Product Growth',
      type: 'conjecture',
      status: 'conjectured',
      ownerId: 'amara',
      x: 420,
      y: 390,
      leanSignature: 'theorem helfgott_growth (A : Finset (SL2 (ZMod p))) (hgen : ⟨A⟩ = ⊤) (hsz : |A| < p^(3 - δ)) : |A * A * A| ≥ |A|^(1 + ε)',
      notes: 'Translating the trace-map reduction and maximal torus intersection argument into Mathlib ZMod p algebraic geometry lemmas.',
      priorArtRefs: ['arXiv:math/0509075', 'MR2415383'],
      createdAt: '2026-12-18T13:10:00Z',
      updatedAt: '2026-12-20T10:02:00Z',
    },
    {
      id: 'node-bsg',
      code: 'CONS-6',
      label: 'Non-Abelian Balog–Szemerédi–Gowers',
      type: 'construction',
      status: 'blocked',
      ownerId: 'amara',
      x: 645,
      y: 390,
      leanSignature: 'theorem nonabelian_bsg (A : Finset G) (E : Energy G A ≥ |A|^3 / K) : ∃ H : Finset G, |H| ≥ |A|/K^C ∧ |H*H*H| ≤ K^C * |H|',
      notes: 'Currently blocked on Mathlib Plünnecke–Ruzsa formalization for non-commutative groups (Tao 2008 multiplicative variant).',
      priorArtRefs: ['arXiv:math/0601032', 'Zbl 1185.11014'],
      createdAt: '2026-12-18T17:45:00Z',
      updatedAt: '2026-12-20T08:15:00Z',
    },
    {
      id: 'node-deadend-cheeger',
      code: 'DEAD-7',
      label: 'Direct Elementary Cheeger Route',
      type: 'dead_end',
      status: 'blocked',
      ownerId: 'amara',
      x: 865,
      y: 390,
      leanSignature: '-- Abandoned: conductance h(G) bound yields Ω(1 / log p) instead of uniform ε₀',
      notes: 'Dead end preserved intentionally for team awareness. Direct vertex-expansion counting fails to isolate the coset structure without non-abelian growth.',
      priorArtRefs: ['Zbl 0920.05044'],
      createdAt: '2026-12-19T08:42:53Z',
      updatedAt: '2026-12-19T08:42:53Z',
    },
    {
      id: 'node-prior-selberg',
      code: 'REF-8',
      label: 'Selberg 3/16 Theorem (Analytic Analog)',
      type: 'prior_art',
      status: 'literature',
      ownerId: 'elena',
      x: 310,
      y: 525,
      leanSignature: '-- Prior art: λ₁(Γ(N) \\ ℍ) ≥ 3/16 for congruence subgroups',
      notes: 'Classic congruence lifting route yields stronger bound for arithmetic S, but our theorem targets arbitrary non-arithmetic generating sets.',
      priorArtRefs: ['Zbl 0142.33902', 'MR0182610'],
      createdAt: '2026-12-16T11:30:00Z',
      updatedAt: '2026-12-16T11:30:00Z',
    },
    {
      id: 'node-mathlib-spec',
      code: 'REF-9',
      label: 'Mathlib InnerProductSpace.Spectrum',
      type: 'prior_art',
      status: 'literature',
      ownerId: 'kenji',
      x: 690,
      y: 525,
      leanSignature: 'LinearMap.IsSymmetric.eigenvectorBasis : OrthonormalBasis (Fin n) ℝ E',
      notes: 'Provides spectral decomposition of symmetric adjacency operator over ℝ. Directly reused inside LEM-4 and candidate for trace-moment bounds.',
      priorArtRefs: ['Mathlib.Analysis.InnerProductSpace.Spectrum'],
      createdAt: '2026-12-16T12:15:00Z',
      updatedAt: '2026-12-16T12:15:00Z',
    },
  ];

  const edges: ProofEdge[] = [
    { id: 'e-1', source: 'node-frobenius', target: 'node-goal', relation: 'depends_on', label: 'multiplicity bound' },
    { id: 'e-2', source: 'node-flattening', target: 'node-goal', relation: 'depends_on', label: 'trace decay' },
    { id: 'e-3', source: 'node-girth', target: 'node-goal', relation: 'depends_on', label: 'short walk seed' },
    { id: 'e-4', source: 'node-mixing-lemma', target: 'node-frobenius', relation: 'supports', label: 'spectral gap ↔ cut' },
    { id: 'e-5', source: 'node-helfgott', target: 'node-flattening', relation: 'depends_on', label: 'approximate subgroup' },
    { id: 'e-6', source: 'node-bsg', target: 'node-flattening', relation: 'depends_on', label: 'high L² energy' },
    { id: 'e-7', source: 'node-girth', target: 'node-deadend-cheeger', relation: 'contradicts', label: 'insufficient alone' },
    { id: 'e-8', source: 'node-prior-selberg', target: 'node-goal', relation: 'analogy', label: 'arithmetic lift' },
    { id: 'e-9', source: 'node-mathlib-spec', target: 'node-mixing-lemma', relation: 'supports', label: 'eigenbasis API' },
    { id: 'e-10', source: 'node-mathlib-spec', target: 'node-bsg', relation: 'analogy', label: 'Fourier analogy' },
    { id: 'e-11', source: 'node-helfgott', target: 'node-bsg', relation: 'merged_into', label: 'joint hypothesis' },
  ];

  const workspaces: Record<string, WorkspaceSnapshot> = {
    elena: {
      memberId: 'elena',
      activeBranch: 'ws/elena/l2-flattening-core',
      focusNodeId: 'node-flattening',
      filePath: 'Sequent/PSL2P/Flattening.lean',
      draftNotes:
        'Testing whether we can bypass the sharpest exponent in non-abelian BSG by pairing the L²-flattening step directly with the high-multiplicity trace inequality from Frobenius (LEM-1). If ‖μ^(2k)‖₂² ≤ |G|^(−1+δ) suffices for k = C log p, then we only need a weaker polynomial growth exponent ε > 0 in Helfgott.',
      leanCode: `import Mathlib.Analysis.InnerProductSpace.Spectrum
import Sequent.PSL2P.Frobenius

/-- Core L²-flattening hypothesis conditioned on non-concentration. -/
theorem trace_moment_decay
    {p : ℕ} [Fact p.Prime] (hp : 5 ≤ p)
    (μ : ProbMeasure (PSL2 p)) (k : ℕ)
    (hflat : l2Norm (convPow μ k) ≤ (Fintype.card (PSL2 p) : ℝ) ^ (-(1/2 : ℝ) + δ)) :
    (secondEigenvalue μ) ^ (2 * k) ≤
      (2 : ℝ) / (p - 1) * (Fintype.card (PSL2 p) : ℝ) ^ (2 * δ) := by
  have hdeg := frobenius_min_degree p
  have htr : ((p - 1) / 2 : ℝ) * (secondEigenvalue μ) ^ (2 * k) ≤
      Fintype.card (PSL2 p) * (l2Norm (convPow μ k)) ^ 2 := by
    exact spectral_trace_lower_bound μ k hdeg
  sorry -- awaiting explicit power-algebra lemma for (p - 1)/2`,
      tacticBefore: `p : ℕ
inst : Fact p.Prime
μ : ProbMeasure (PSL2 p)
k : ℕ
hflat : l2Norm (convPow μ k) ≤ |PSL2 p|^(-1/2 + δ)
⊢ (λ₁ μ) ^ (2 * k) ≤ 2 / (p - 1) * |PSL2 p| ^ (2 * δ)`,
      tacticAfter: `p : ℕ
inst : Fact p.Prime
hdeg : ∀ ρ ≠ 1, (p - 1) / 2 ≤ dim ρ
htr : ((p - 1) / 2) * (λ₁ μ)^(2 * k) ≤ |PSL2 p| * ‖μ^k‖₂²
⊢ ((p - 1) / 2) * (λ₁ μ)^(2 * k) ≤ |PSL2 p| ^ (2 * δ)  -- 1 goal remaining`,
      stagedTitle: 'Trace-moment reduction via Frobenius multiplicity',
      stagedStatus: 'staged',
      lastUpdatedAt: '2026-12-20T15:18:00Z',
      lastSavedSummary: 'Reduced spectral gap decay to explicit power-algebra bound after hdeg.',
    },
    kenji: {
      memberId: 'kenji',
      activeBranch: 'ws/kenji/expander-mixing-clean',
      focusNodeId: 'node-mixing-lemma',
      filePath: 'Sequent/Graph/ExpanderMixing.lean',
      draftNotes:
        'Cleaned up the Mathlib spectrum bridge so zero coerced casts appear in the final proof of edge_discrepancy_le. Next step is packaging the finite-dimensional Rayleigh quotient inequality as a reusable API for Elena’s trace_moment_decay.',
      leanCode: `import Mathlib.Combinatorics.SimpleGraph.Basic
import Mathlib.Analysis.InnerProductSpace.Spectrum

theorem edge_discrepancy_le
    {V : Type*} [Fintype V] [DecidableEq V]
    (G : SimpleGraph V) (d : ℕ) (hreg : G.IsRegularOfDegree d)
    (A B : Finset V) (λ₁ : ℝ) (hλ : SecondEigenvalueBound G λ₁) :
    |((edgeCount G A B : ℝ) - (d : ℝ) * A.card * B.card / Fintype.card V)| ≤
      λ₁ * Real.sqrt (A.card * B.card) := by
  let u := indicatorOrthogonal A
  let v := indicatorOrthogonal B
  have hcs := abs_real_inner_le_norm (adjOp G u) v
  have hbound : ‖adjOp G u‖ ≤ λ₁ * ‖u‖ := hλ u (indicatorOrthogonal_mem A)
  calc |((edgeCount G A B : ℝ) - d * A.card * B.card / Fintype.card V)|
      = |inner (adjOp G u) v| := by exact inner_eq_edge_discrepancy G hreg A B
    _ ≤ ‖adjOp G u‖ * ‖v‖ := hcs
    _ ≤ λ₁ * ‖u‖ * ‖v‖ := by gcongr
    _ ≤ λ₁ * Real.sqrt (A.card * B.card) := orthogonal_norm_le A B`,
      tacticBefore: `G : SimpleGraph V
hreg : G.IsRegularOfDegree d
u v : EuclideanSpace ℝ V
⊢ |⟪adjOp G u, v⟫| ≤ λ₁ * Real.sqrt (A.card * B.card)`,
      tacticAfter: `Goals accomplished ✓  (0 sorry · 0 warnings · 84 lines)`,
      stagedTitle: 'Zero-sorry Expander Mixing Lemma formalization',
      stagedStatus: 'merged',
      lastUpdatedAt: '2026-12-19T19:42:00Z',
      lastSavedSummary: 'Replaced manual sum split with calc block and gcongr; zero sorry.',
    },
    amara: {
      memberId: 'amara',
      activeBranch: 'ws/amara/helfgott-trace-map',
      focusNodeId: 'node-helfgott',
      filePath: 'Sequent/PSL2P/HelfgottGrowth.lean',
      draftNotes:
        'Investigating why non-abelian BSG is stalling in Mathlib. Alternative idea: follow Tao’s 2008 simplified energy argument using the trace map tr : SL(2, F_p) → F_p directly on symmetric subsets A = A⁻¹. Avoiding the general non-commutative Plünnecke–Ruzsa lemma could cut formalization effort by ~600 lines.',
      leanCode: `import Mathlib.Data.ZMod.Basic
import Mathlib.LinearAlgebra.Matrix.SpecialLinearGroup

/-- Trace fiber cardinality bound for conjugacy-dense subsets of SL(2, F_p). -/
lemma trace_map_image_bound
    (p : ℕ) [Fact p.Prime] (A : Finset (SL2 (ZMod p)))
    (hsym : ∀ g ∈ A, g⁻¹ ∈ A) (hnonab : ¬ IsAbelianSubgroup A) :
    ((A * A * A).image Matrix.trace).card ≥
      min p (Nat.floor ((A.card : ℝ) ^ (1 / 3 : ℝ))) := by
  by_contra h
  push_neg at h
  -- Contradicts torus centralizer non-concentration
  sorry`,
      tacticBefore: `A : Finset (SL2 (ZMod p))
hsym : ∀ g ∈ A, g⁻¹ ∈ A
⊢ min p ⌊|A|^(1/3)⌋ ≤ |(A * A * A).image trace|`,
      tacticAfter: `h : |(A * A * A).image trace| < min p ⌊|A|^(1/3)⌋
⊢ False  -- requires centralizer fiber bound`,
      stagedTitle: 'Trace-map growth shortcut avoiding full BSG',
      stagedStatus: 'draft',
      lastUpdatedAt: '2026-12-20T14:05:00Z',
      lastSavedSummary: 'Drafted trace_map_image_bound to test shortcut around non-abelian BSG.',
    },
    tomas: {
      memberId: 'tomas',
      activeBranch: 'readonly/audit-review',
      focusNodeId: 'node-goal',
      filePath: 'Audit/ReviewNotes.md',
      draftNotes:
        'Reviewer session (read-only RBAC scope). Verified citation alignment between node-frobenius and MR2371376. Recommend recording explicit prime threshold p ≥ 5 inside the docstring of uniform_spectral_gap before Milestone 2 OSF preprint release.',
      leanCode: `-- Read-only reviewer workspace
-- Verified citations:
--   [1] Bourgain–Gamburd (2008), Ann. of Math. 167(2), 625–642
--   [2] Helfgott (2008), Ann. of Math. 167(2), 601–623
--   [3] Tao (2008), Combinatorica 28(5), 547–594
-- Status: Pending PI approval gate on pub-002`,
      tacticBefore: `RBAC Policy: reviewer (read-only)`,
      tacticAfter: `Audit check: 3 citations verified · 1 docstring note open`,
      stagedTitle: 'Citation & boundary condition review',
      stagedStatus: 'draft',
      lastUpdatedAt: '2026-12-20T13:10:00Z',
      lastSavedSummary: 'Completed independent review of citation anchors for Milestone 2.',
    },
  };

  // Vector DB Corpus: 20 mathematically grounded documents across 5 sources and 5 clusters
  const rawDocs: Array<Omit<VectorDoc, 'embedding'> & { rawVec: number[] }> = [
    {
      id: 'vec-01', refId: 'arXiv:math/0606435', title: 'Uniform expansion bounds for Cayley graphs of SL₂(𝔽ₚ)',
      source: 'arXiv', cluster: 'Spectral Theory', year: 2008, authors: 'J. Bourgain, A. Gamburd',
      snippet: 'Proves uniform spectral gap for symmetric generating sets of SL₂(𝔽ₚ) with girth Ω(log p) via L²-flattening and quasirandomness.',
      leanOrTex: '\\|\\mu * \\mu\\|_2 \\le |G|^{-\\gamma} \\|\\mu\\|_2', linkedNodeId: 'node-flattening',
      umapX: 0.42, umapY: 0.28, tsneX: 0.38, tsneY: 0.31,
      rawVec: [0.95, 0.90, 0.92, 0.65, 0.12, 0.52, 0.88, 0.94, 0.40, 0.72, 0.30, 0.55],
    },
    {
      id: 'vec-02', refId: 'arXiv:math/0509075', title: 'Growth and generation in SL₂(ℤ/pℤ)',
      source: 'arXiv', cluster: 'Additive Combinatorics', year: 2008, authors: 'H. A. Helfgott',
      snippet: 'Establishes the triple product theorem |A³| ≥ |A|^(1+ε) for proper generating subsets of SL₂(𝔽ₚ) below full cardinality.',
      leanOrTex: '|A \\cdot A \\cdot A| \\ge |A|^{1 + \\varepsilon}', linkedNodeId: 'node-helfgott',
      umapX: 0.73, umapY: 0.34, tsneX: 0.76, tsneY: 0.28,
      rawVec: [0.22, 0.45, 0.96, 0.28, 0.10, 0.18, 0.98, 0.52, 0.58, 0.14, 0.20, 0.92],
    },
    {
      id: 'vec-03', refId: 'Mathlib.Analysis.InnerProductSpace.Spectrum', title: 'Spectral theorem for symmetric finite-dimensional operators',
      source: 'Mathlib', cluster: 'Lean 4 / Mathlib', year: 2026, authors: 'Mathlib Community',
      snippet: 'Provides orthonormal eigenbasis and real eigenvalues for self-adjoint linear maps on finite-dimensional Euclidean spaces.',
      leanOrTex: 'LinearMap.IsSymmetric.eigenvectorBasis', linkedNodeId: 'node-mathlib-spec',
      umapX: 0.16, umapY: 0.72, tsneX: 0.18, tsneY: 0.69,
      rawVec: [0.78, 0.14, 0.05, 0.22, 0.98, 0.32, 0.05, 0.15, 0.18, 0.10, 0.08, 0.05],
    },
    {
      id: 'vec-04', refId: 'MR2371376', title: 'Quasirandom groups',
      source: 'MathSciNet', cluster: 'Group Representation', year: 2008, authors: 'W. T. Gowers',
      snippet: 'Links minimal nontrivial irreducible representation degree D(G) directly to mixing of product sets and L² norm amplification.',
      leanOrTex: '|\\{(a,b)\\in A\\times B : ab \\in C\\} - |A||B||C|/|G|| \\le \\sqrt{|G||A||B||C|/D}', linkedNodeId: 'node-frobenius',
      umapX: 0.24, umapY: 0.24, tsneX: 0.21, tsneY: 0.22,
      rawVec: [0.68, 0.52, 0.74, 0.98, 0.08, 0.72, 0.45, 0.70, 0.88, 0.22, 0.12, 0.48],
    },
    {
      id: 'vec-05', refId: 'Zbl 1185.11014', title: 'Product set estimates for non-commutative groups',
      source: 'zbMATH', cluster: 'Additive Combinatorics', year: 2008, authors: 'T. Tao',
      snippet: 'Non-abelian generalization of Balog–Szemerédi–Gowers and Ruzsa triangle inequality yielding approximate subgroup structure.',
      leanOrTex: 'E(A,A) \\ge |A|^3/K \\implies \\exists H,\\ |H^3| \\le K^C |H|', linkedNodeId: 'node-bsg',
      umapX: 0.78, umapY: 0.51, tsneX: 0.81, tsneY: 0.49,
      rawVec: [0.18, 0.30, 0.32, 0.36, 0.08, 0.22, 0.92, 0.78, 0.20, 0.18, 0.12, 0.98],
    },
    {
      id: 'vec-06', refId: 'Zbl 0142.33902', title: 'On the estimation of Fourier coefficients of modular forms',
      source: 'zbMATH', cluster: 'Arithmetic Geometry', year: 1965, authors: 'A. Selberg',
      snippet: 'Establishes the λ₁ ≥ 3/16 spectral gap lower bound for congruence quotients Γ(N)\\ℍ via Kloosterman sums.',
      leanOrTex: '\\lambda_1(\\Gamma(N) \\backslash \\mathbb{H}) \\ge \\tfrac{3}{16}', linkedNodeId: 'node-prior-selberg',
      umapX: 0.56, umapY: 0.78, tsneX: 0.58, tsneY: 0.81,
      rawVec: [0.88, 0.34, 0.62, 0.44, 0.05, 0.20, 0.12, 0.15, 0.50, 0.12, 0.98, 0.08],
    },
    {
      id: 'vec-07', refId: 'Sequent/LEM-4', title: 'Expander mixing discrepancy lemma (Lean 4 verified)',
      source: 'Project', cluster: 'Lean 4 / Mathlib', year: 2026, authors: 'K. Takahashi',
      snippet: 'Project-verified Lean 4 theorem proving edge count discrepancy bound in regular graphs with zero sorry placeholders.',
      leanOrTex: 'theorem edge_discrepancy_le : |e(A,B) - d|A||B|/|V|| ≤ λ₁ √(|A||B|)', linkedNodeId: 'node-mixing-lemma',
      umapX: 0.22, umapY: 0.62, tsneX: 0.25, tsneY: 0.59,
      rawVec: [0.86, 0.74, 0.10, 0.25, 0.95, 0.96, 0.08, 0.22, 0.12, 0.38, 0.05, 0.10],
    },
    {
      id: 'vec-08', refId: 'Sequent/LEM-1', title: 'Frobenius irrep degree bound for PSL(2, p)',
      source: 'Project', cluster: 'Group Representation', year: 2026, authors: 'A. Okafor',
      snippet: 'Staged lower bound dim(ρ) ≥ (p-1)/2 for nontrivial irreducible complex representations of PSL(2, p).',
      leanOrTex: 'lemma frobenius_min_degree : (p - 1) / 2 ≤ dim ρ', linkedNodeId: 'node-frobenius',
      umapX: 0.29, umapY: 0.32, tsneX: 0.27, tsneY: 0.29,
      rawVec: [0.58, 0.35, 0.94, 0.96, 0.64, 0.24, 0.18, 0.42, 0.92, 0.10, 0.14, 0.12],
    },
    {
      id: 'vec-09', refId: 'arXiv:0809.3982', title: 'Expansion in SL₂(ℤ/qℤ) for arbitrary moduli',
      source: 'arXiv', cluster: 'Arithmetic Geometry', year: 2009, authors: 'J. Bourgain, A. Gamburd',
      snippet: 'Extends non-concentration of random walks in proper subgroups from prime p to square-free moduli q via girth estimates.',
      leanOrTex: '\\mu^{(\\ell)}(H) \\le q^{-\\eta} \\text{ for } \\ell \\asymp \\log q', linkedNodeId: 'node-girth',
      umapX: 0.51, umapY: 0.64, tsneX: 0.49, tsneY: 0.66,
      rawVec: [0.80, 0.72, 0.85, 0.40, 0.08, 0.44, 0.70, 0.62, 0.34, 0.88, 0.82, 0.36],
    },
    {
      id: 'vec-10', refId: 'Mathlib.RepresentationTheory.Basic', title: 'Finite-dimensional group representations over k',
      source: 'Mathlib', cluster: 'Lean 4 / Mathlib', year: 2026, authors: 'Mathlib Community',
      snippet: 'Defines FDRep, subrepresentations, Schur invariance lemmas, and group algebra module equivalences.',
      leanOrTex: 'structure FDRep (k G : Type*) [Field k] [Group G]',
      umapX: 0.14, umapY: 0.51, tsneX: 0.14, tsneY: 0.49,
      rawVec: [0.15, 0.10, 0.35, 0.90, 0.96, 0.08, 0.06, 0.08, 0.74, 0.06, 0.10, 0.05],
    },
    {
      id: 'vec-11', refId: 'Mathlib.GroupTheory.Subgroup.Basic', title: 'Subgroup lattice and normalizer API in Lean 4',
      source: 'Mathlib', cluster: 'Lean 4 / Mathlib', year: 2026, authors: 'Mathlib Community',
      snippet: 'Core Lean 4 formalization of proper subgroups, coset indices, Lagrange theorem, and generated closure Subgroup.closure.',
      leanOrTex: 'def Subgroup.closure (k : Set G) : Subgroup G',
      umapX: 0.25, umapY: 0.81, tsneX: 0.28, tsneY: 0.84,
      rawVec: [0.08, 0.42, 0.44, 0.40, 0.98, 0.10, 0.25, 0.08, 0.14, 0.12, 0.08, 0.14],
    },
    {
      id: 'vec-12', refId: 'MR2415383', title: 'Approximate subgroups of linear groups',
      source: 'MathSciNet', cluster: 'Additive Combinatorics', year: 2011, authors: 'E. Breuillard, B. Green, T. Tao',
      snippet: 'Classification of K-approximate subgroups in SL_n(𝔽_p) unifying Helfgott growth and escape from subvarieties.',
      leanOrTex: 'A^2 \\subseteq X A,\\ |X| \\le K',
      umapX: 0.69, umapY: 0.45, tsneX: 0.72, tsneY: 0.43,
      rawVec: [0.24, 0.40, 0.82, 0.35, 0.05, 0.18, 0.94, 0.44, 0.38, 0.22, 0.28, 0.90],
    },
    {
      id: 'vec-13', refId: 'Zbl 1168.05031', title: 'Expander graphs and their applications',
      source: 'zbMATH', cluster: 'Spectral Theory', year: 2006, authors: 'S. Hoory, N. Linial, A. Wigderson',
      snippet: 'Survey linking spectral gap, Cheeger constant, random walk mixing times, and the expander mixing lemma.',
      leanOrTex: '\\tfrac{h(G)^2}{2d} \\le \\lambda_0 - \\lambda_1 \\le 2h(G)',
      umapX: 0.36, umapY: 0.45, tsneX: 0.33, tsneY: 0.46,
      rawVec: [0.96, 0.92, 0.18, 0.24, 0.14, 0.96, 0.16, 0.32, 0.12, 0.86, 0.18, 0.14],
    },
    {
      id: 'vec-14', refId: 'arXiv:1109.1806', title: 'Super-strong approximation for Zariski dense subgroups',
      source: 'arXiv', cluster: 'Arithmetic Geometry', year: 2012, authors: 'A. Salehi Golsefidy, P. Varjú',
      snippet: 'Extends Bourgain–Gamburd expansion framework to semisimple algebraic groups via escape from proper subvarieties.',
      leanOrTex: '\\mathbb{P}(w_n \\in V) \\le C e^{-cn}',
      umapX: 0.61, umapY: 0.71, tsneX: 0.63, tsneY: 0.73,
      rawVec: [0.76, 0.62, 0.64, 0.50, 0.06, 0.38, 0.68, 0.54, 0.28, 0.82, 0.94, 0.30],
    },
    {
      id: 'vec-15', refId: 'Mathlib.Data.Matrix.SpecialLinearGroup', title: 'SpecialLinearGroup over commutative rings',
      source: 'Mathlib', cluster: 'Lean 4 / Mathlib', year: 2026, authors: 'Mathlib Community',
      snippet: 'Formal definition of SL(n, R) with determinant-1 subgroup structure, inverse formula for n = 2, and ZMod p specialization.',
      leanOrTex: 'abbrev Matrix.SpecialLinearGroup (n R : Type*)',
      umapX: 0.19, umapY: 0.78, tsneX: 0.16, tsneY: 0.80,
      rawVec: [0.06, 0.25, 0.88, 0.32, 0.98, 0.05, 0.12, 0.05, 0.22, 0.05, 0.14, 0.05],
    },
    {
      id: 'vec-16', refId: 'MR1261192', title: 'Ramanujan graphs (LPS construction)',
      source: 'MathSciNet', cluster: 'Arithmetic Geometry', year: 1988, authors: 'A. Lubotzky, R. Phillips, P. Sarnak',
      snippet: 'Constructs explicit (p+1)-regular optimal expanders as Cayley graphs on PSL(2, ℤ/qℤ) using quaternion algebras.',
      leanOrTex: '|\\lambda| \\le 2\\sqrt{p}',
      umapX: 0.66, umapY: 0.84, tsneX: 0.67, tsneY: 0.86,
      rawVec: [0.94, 0.94, 0.88, 0.42, 0.06, 0.62, 0.14, 0.18, 0.46, 0.56, 0.95, 0.10],
    },
    {
      id: 'vec-17', refId: 'Sequent/CONJ-2', title: 'Bourgain–Gamburd L²-flattening step (active draft)',
      source: 'Project', cluster: 'Spectral Theory', year: 2026, authors: 'E. Rostova',
      snippet: 'Working reduction connecting convolution L² norm decay directly to second eigenvalue trace multiplicity bound.',
      leanOrTex: 'theorem trace_moment_decay : λ₁^(2k) ≤ 2/(p-1) * |G|^(2δ)', linkedNodeId: 'node-flattening',
      umapX: 0.47, umapY: 0.23, tsneX: 0.44, tsneY: 0.24,
      rawVec: [0.92, 0.78, 0.88, 0.68, 0.72, 0.48, 0.74, 0.96, 0.58, 0.76, 0.22, 0.42],
    },
    {
      id: 'vec-18', refId: 'Zbl 1173.11011', title: 'Random walks on finite groups and expansion',
      source: 'zbMATH', cluster: 'Spectral Theory', year: 2009, authors: 'E. Lindenstrauss, P. Varjú',
      snippet: 'Treats convolution entropy and L² flattening as equivalent criteria for rapid mixing of non-lazy walks on finite groups.',
      leanOrTex: 'H_2(\\mu^{*k}) = -\\log \\|\\mu^{*k}\\|_2^2',
      umapX: 0.45, umapY: 0.36, tsneX: 0.46, tsneY: 0.38,
      rawVec: [0.84, 0.76, 0.44, 0.58, 0.08, 0.48, 0.46, 0.92, 0.38, 0.96, 0.24, 0.40],
    },
    {
      id: 'vec-19', refId: 'arXiv:1402.5051', title: 'Mixing times and cutoff on finite simple groups',
      source: 'arXiv', cluster: 'Group Representation', year: 2014, authors: 'P. Diaconis, M. Shahshahani',
      snippet: 'Character-theoretic upper bound lemma linking total variation distance to sum of squared Fourier coefficients over irreps.',
      leanOrTex: '\\|\\mu^{*k} - U\\|_{TV}^2 \\le \\tfrac{1}{4} \\sum_{\\rho \\ne 1} d_\\rho \\operatorname{tr}(\\hat{\\mu}(\\rho)^k (\\hat{\\mu}(\\rho)^k)^*)',
      umapX: 0.32, umapY: 0.19, tsneX: 0.30, tsneY: 0.16,
      rawVec: [0.70, 0.54, 0.46, 0.94, 0.06, 0.40, 0.18, 0.62, 0.98, 0.90, 0.12, 0.18],
    },
    {
      id: 'vec-20', refId: 'Sequent/DEAD-7', title: 'Direct elementary Cheeger route (blocked dead end)',
      source: 'Project', cluster: 'Spectral Theory', year: 2026, authors: 'A. Okafor',
      snippet: 'Archived negative result: naïve conductance counting on non-symmetric pairs S = {a, b} fails to maintain uniform gap as p → ∞.',
      leanOrTex: '-- Dead end: Ω(1 / log p) lower bound only', linkedNodeId: 'node-deadend-cheeger',
      umapX: 0.58, umapY: 0.48, tsneX: 0.54, tsneY: 0.51,
      rawVec: [0.74, 0.80, 0.48, 0.14, 0.24, 0.84, 0.10, 0.12, 0.08, 0.44, 0.10, 0.16],
    },
  ];

  const vectorDocs: VectorDoc[] = rawDocs.map(({ rawVec, ...rest }) => ({
    ...rest,
    embedding: normalizeVector(rawVec),
  }));

  const messages: ChatMessage[] = [
    {
      id: 'msg-1',
      channel: 'general',
      authorId: 'elena',
      body: 'Welcome to Milestone 2. Remember the platform is locked exclusively to PRJ-001 so all RAG indices, Lean tactic states, and audit hashes remain strictly scoped to the PSL(2, p) spectral gap proof.',
      linkedNodeId: 'node-goal',
      pinned: true,
      timestamp: '2026-12-19T09:10:00Z',
    },
    {
      id: 'msg-2',
      channel: 'formalization',
      authorId: 'kenji',
      body: 'ExpanderMixing.edge_discrepancy_le just passed with zero sorry. I pushed the calc block to ws/kenji/expander-mixing-clean — Elena, you can import inner_eq_edge_discrepancy directly into trace_moment_decay.',
      linkedNodeId: 'node-mixing-lemma',
      pinned: false,
      timestamp: '2026-12-19T14:32:00Z',
    },
    {
      id: 'msg-3',
      channel: 'literature',
      authorId: 'amara',
      body: 'Flagging that elementary Cheeger counting stalls at Ω(1 / log p). Vector space cluster between arXiv:math/0509075 and MR2415383 suggests bypassing full non-abelian BSG via the trace map tr : SL(2, F_p) → F_p directly.',
      linkedNodeId: 'node-helfgott',
      pinned: true,
      timestamp: '2026-12-20T10:18:00Z',
    },
    {
      id: 'msg-4',
      channel: 'general',
      authorId: 'tomas',
      body: 'Audit note: citation mapping for LEM-1 (MR2371376) checks out cleanly. Please add the explicit p ≥ 5 guard inside the release summary before approving pub-002 for OSF.',
      linkedNodeId: 'node-frobenius',
      pinned: false,
      timestamp: '2026-12-20T13:14:00Z',
    },
  ];

  const publishJobs: PublishJob[] = [
    {
      id: 'pub-001',
      pipeline: 'session_snapshot',
      title: 'Session Snapshot · Expander Mixing zero-sorry verification',
      targetPlatform: 'GitHub Branch/PR',
      branchOrTag: 'formal/session/kenji-2026-12-20',
      requestedById: 'kenji',
      status: 'published',
      requiresApproval: false,
      diffStats: { filesChanged: 3, additions: 142, deletions: 38 },
      payloadPreview: `commit 4f91a2c · author: Prof. Kenji Takahashi <0000-0003-7712-9045>
branch: formal/session/kenji-2026-12-20 -> PR #48
files:
  M Sequent/Graph/ExpanderMixing.lean (+84 / -26)
  A Audit/snapshots/2026-12-20T07-55-18Z.json (+41 / -0)
  M lakefile.lean (+17 / -12)
audit_head_sha256: linked to seq #4`,
      rateLimitNote: 'GitHub REST quota remaining: 4,812 / 5,000 req·hr (exponential backoff armed)',
      retryCount: 0,
      externalRef: 'PR #48 (dry-run staging adapter)',
      createdAt: '2026-12-20T07:55:18Z',
      updatedAt: '2026-12-20T07:56:02Z',
    },
    {
      id: 'pub-002',
      pipeline: 'status_summary',
      title: 'Milestone 2 Public Status Summary · L² Flattening Bridge',
      targetPlatform: 'OSF Preprint',
      branchOrTag: 'milestone-2-draft-v0.4',
      requestedById: 'elena',
      status: 'pending_approval',
      requiresApproval: true,
      diffStats: { filesChanged: 6, additions: 318, deletions: 44 },
      payloadPreview: `# Milestone 2 Status Summary — Uniform Spectral Gap over PSL(2, p)
Verified modules (3):
  - LEM-1 Frobenius Irrep Degree ≥ (p−1)/2
  - LEM-3 High Girth Escape from Proper Subgroups
  - LEM-4 Expander Mixing Discrepancy (Lean 4, 0 sorry)
Active bottlenecks (2):
  - CONJ-2 L²-Flattening step (power-algebra reduction open)
  - CONS-6 Non-abelian BSG (evaluating trace-map shortcut)
Preserved dead end (1):
  - DEAD-7 Elementary Cheeger route (archived with reason)
Gate: Requires Principal Investigator sign-off prior to external deposit.`,
      rateLimitNote: 'OSF v2 API limit: 100 req/min · Pre-release human gate active',
      retryCount: 0,
      createdAt: '2026-12-20T12:30:04Z',
      updatedAt: '2026-12-20T12:30:04Z',
    },
    {
      id: 'pub-003',
      pipeline: 'status_summary',
      title: 'Zenodo Archival Deposit · Formal Proof Bundle & Audit Chain',
      targetPlatform: 'Zenodo Deposit',
      branchOrTag: 'v0.4.0-rc1',
      requestedById: 'elena',
      status: 'pending_approval',
      requiresApproval: true,
      diffStats: { filesChanged: 14, additions: 912, deletions: 120 },
      payloadPreview: `deposit_type: software / publication
concept_doi: 10.5281/zenodo.14089231
contributors:
  - Rostova, Elena (ORCID 0000-0002-4189-3104)
  - Takahashi, Kenji (ORCID 0000-0003-7712-9045)
  - Okafor, Amara (ORCID 0000-0001-8834-6217)
  - Novak, Tomas (ORCID 0000-0002-6501-4490)
bundle: sequent-psl2p-lean4.tar.gz + audit-chain.sha256`,
      rateLimitNote: 'Zenodo API limit: 60 req/min · 2,000 req/hr · Retry queue idle',
      retryCount: 0,
      createdAt: '2026-12-20T14:15:22Z',
      updatedAt: '2026-12-20T14:15:22Z',
    },
    {
      id: 'pub-004',
      pipeline: 'session_snapshot',
      title: 'Session Snapshot · Trace-map growth shortcut draft',
      targetPlatform: 'GitHub Branch/PR',
      branchOrTag: 'formal/session/amara-2026-12-20',
      requestedById: 'amara',
      status: 'rate_limited_retry',
      requiresApproval: false,
      diffStats: { filesChanged: 2, additions: 64, deletions: 9 },
      payloadPreview: `commit 8b10e4d · author: Dr. Amara Okafor <0000-0001-8834-6217>
branch: formal/session/amara-2026-12-20
files:
  A Sequent/PSL2P/HelfgottGrowth.lean (+52 / -0)
  M Audit/notes/trace-shortcut.md (+12 / -9)`,
      rateLimitNote: 'Secondary rate limit simulated (HTTP 429) · Backoff attempt 1/3 scheduled',
      retryCount: 1,
      createdAt: '2026-12-20T14:08:00Z',
      updatedAt: '2026-12-20T14:12:44Z',
    },
  ];

  return {
    activeProject,
    members,
    workspaces,
    nodes,
    edges,
    vectorDocs,
    messages,
    auditLog: buildSeedAuditLog(),
    publishJobs,
  };
}

class SequentStore {
  private data: ServerStoreData;

  constructor() {
    this.data = this.load();
  }

  private load(): ServerStoreData {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf-8');
        const parsed = JSON.parse(raw) as ServerStoreData;
        if (parsed?.activeProject?.id && Array.isArray(parsed?.members)) {
          return parsed;
        }
      }
    } catch {
      // Fall back cleanly to fresh seed when store file is absent or unreadable
    }
    const seed = createInitialSeed();
    this.saveData(seed);
    return seed;
  }

  private saveData(data: ServerStoreData): void {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
  }

  private pending?: NodeJS.Timeout;

  // Coalesces bursts of changes (a route plus its audit entries) into one disk write.
  public save(): void {
    this.pending ??= setTimeout(() => this.flush(), 100);
  }

  public flush(): void {
    if (!this.pending) return;
    clearTimeout(this.pending);
    this.pending = undefined;
    this.saveData(this.data);
  }

  public getData(): ServerStoreData {
    return this.data;
  }

  public appendAudit(input: Omit<AuditEntry, 'seq' | 'id' | 'timestamp' | 'prevHash' | 'entryHash'>): AuditEntry {
    const log = this.data.auditLog;
    const prevHash = log.length > 0 ? log[log.length - 1].entryHash : GENESIS_HASH;
    const seq = log.length + 1;
    const partial: Omit<AuditEntry, 'entryHash'> = {
      seq,
      id: `aud-${String(seq).padStart(3, '0')}`,
      timestamp: new Date().toISOString(),
      prevHash,
      ...input,
    };
    const entryHash = computeAuditHash(partial);
    const entry: AuditEntry = { ...partial, entryHash };
    log.push(entry);
    this.save();
    return entry;
  }

  public verifyAuditChain() {
    let prevHash = GENESIS_HASH;
    for (const entry of this.data.auditLog) {
      const { entryHash, ...rest } = entry;
      const expected = computeAuditHash({ ...rest, prevHash });
      if (entry.prevHash !== prevHash || expected !== entryHash) {
        return {
          valid: false,
          checkedCount: this.data.auditLog.length,
          brokenAtSeq: entry.seq,
          genesisHash: GENESIS_HASH,
          headHash: this.data.auditLog[this.data.auditLog.length - 1]?.entryHash ?? GENESIS_HASH,
          verifiedAt: new Date().toISOString(),
        };
      }
      prevHash = entryHash;
    }
    return {
      valid: true,
      checkedCount: this.data.auditLog.length,
      brokenAtSeq: null,
      genesisHash: GENESIS_HASH,
      headHash: prevHash,
      verifiedAt: new Date().toISOString(),
    };
  }
}

export const store = new SequentStore();
