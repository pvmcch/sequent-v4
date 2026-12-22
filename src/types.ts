export type MemberRole = 'pi' | 'formalizer' | 'researcher' | 'reviewer';

export type NodeType =
  | 'goal'
  | 'lemma'
  | 'conjecture'
  | 'dead_end'
  | 'prior_art'
  | 'construction';

export type NodeStatus = 'verified' | 'conjectured' | 'blocked' | 'literature';

export type EdgeRelation =
  | 'depends_on'
  | 'supports'
  | 'contradicts'
  | 'analogy'
  | 'merged_into';

export type VectorSource = 'Mathlib' | 'arXiv' | 'zbMATH' | 'MathSciNet' | 'Project';

export type VectorCluster =
  | 'Spectral Theory'
  | 'Group Representation'
  | 'Lean 4 / Mathlib'
  | 'Arithmetic Geometry'
  | 'Additive Combinatorics';

export type PublishPipelineType = 'session_snapshot' | 'status_summary';

export type PublishJobStatus =
  | 'pending_approval'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'rate_limited_retry';

export interface ActiveProject {
  id: string;
  code: string;
  title: string;
  shortTitle: string;
  problemStatement: string;
  targetBound: string;
  lockStatus: 'LOCKED';
  lockedAt: string;
  lockedById: string;
  leanVersion: string;
  mathlibCommit: string;
  githubRepo: string;
  defaultBranch: string;
  osfNodeId: string;
  zenodoConceptDoi: string;
  figshareCollectionId: string;
  milestoneLabel: string;
  targetDate: string;
}

export interface RolePermissions {
  editOwnWorkspace: boolean;
  stageContribution: boolean;
  editProofGraph: boolean;
  mergeToMainGoal: boolean;
  approvePublicRelease: boolean;
  triggerSessionSnapshot: boolean;
  manageProjectLock: boolean;
  viewAuditLog: boolean;
  postMessages: boolean;
}

export interface Member {
  id: string;
  name: string;
  shortName: string;
  title: string;
  institution: string;
  role: MemberRole;
  roleLabel: string;
  orcid: string;
  email: string;
  avatarUrl: string;
  accentHex: string;
  specialty: string;
  permissions: RolePermissions;
}

export interface WorkspaceSnapshot {
  memberId: string;
  activeBranch: string;
  focusNodeId: string;
  filePath: string;
  draftNotes: string;
  leanCode: string;
  tacticBefore: string;
  tacticAfter: string;
  stagedTitle: string;
  stagedStatus: 'draft' | 'staged' | 'merged';
  lastUpdatedAt: string;
  lastSavedSummary: string;
}

export interface ProofNode {
  id: string;
  code: string;
  label: string;
  type: NodeType;
  status: NodeStatus;
  ownerId: string;
  x: number;
  y: number;
  leanSignature: string;
  notes: string;
  priorArtRefs: string[];
  createdAt: string;
  updatedAt: string;
  claimedById?: string;
  claimedAt?: string;
}

export interface Approach {
  id: string;
  name: string;
  nodeIds: string[];
  stalledNote: string;
  description?: string;
  goalId?: string;
  authorIds?: string[];
}

export interface Relation {
  key: string;
  kind: 'same' | 'duality';
}

export interface PriorSource {
  id: string;
  title: string;
  link: string;
  summary: string;
  assumptions: string;
  nodeIds: string[];
  addedById: string;
}

export interface ProofEdge {
  id: string;
  source: string;
  target: string;
  relation: EdgeRelation;
  label: string;
}

export interface VectorDoc {
  id: string;
  refId: string;
  title: string;
  source: VectorSource;
  cluster: VectorCluster;
  year: number;
  authors: string;
  snippet: string;
  leanOrTex: string;
  linkedNodeId?: string;
  umapX: number;
  umapY: number;
  tsneX: number;
  tsneY: number;
  embedding: number[];
}

export interface ChatMessage {
  id: string;
  channel: 'general' | 'formalization' | 'literature';
  authorId: string;
  body: string;
  linkedNodeId?: string;
  pinned: boolean;
  timestamp: string;
}

export interface AuditEntry {
  seq: number;
  id: string;
  timestamp: string;
  actorId: string;
  actorType: 'human' | 'agent';
  action: string;
  targetType: 'workspace' | 'proof_node' | 'proof_edge' | 'rag_query' | 'publish_job' | 'project_lock' | 'auth' | 'comms' | 'approach';
  targetId: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
  prevHash: string;
  entryHash: string;
}

export interface PublishJob {
  id: string;
  pipeline: PublishPipelineType;
  title: string;
  targetPlatform: 'GitHub Branch/PR' | 'GitHub Release' | 'OSF Preprint' | 'Zenodo Deposit' | 'Figshare Staging';
  branchOrTag: string;
  requestedById: string;
  status: PublishJobStatus;
  requiresApproval: boolean;
  approverId?: string;
  approvalNote?: string;
  diffStats: {
    filesChanged: number;
    additions: number;
    deletions: number;
  };
  payloadPreview: string;
  rateLimitNote: string;
  retryCount: number;
  externalRef?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppStateSnapshot {
  activeProject: ActiveProject;
  members: Member[];
  workspaces: Record<string, WorkspaceSnapshot>;
  nodes: ProofNode[];
  edges: ProofEdge[];
  vectorDocs: VectorDoc[];
  messages: ChatMessage[];
  auditLog: AuditEntry[];
  publishJobs: PublishJob[];
  presenceIds: string[];
  currentMemberId: string;
}

export interface RagResultItem {
  doc: VectorDoc;
  similarity: number;
}

export interface RagQueryResponse {
  query: string;
  mode: string;
  retrieved: RagResultItem[];
  gapWarning: string | null;
  synthesis: string;
  crossDomainAnalogies: string[];
  suggestedNextChecks: string[];
  auditEntry: AuditEntry;
}

export interface AuditVerifyResponse {
  valid: boolean;
  checkedCount: number;
  brokenAtSeq: number | null;
  genesisHash: string;
  headHash: string;
  verifiedAt: string;
}
