export type AccountStatus = 'live' | 'die' | 'unchecked';
export type ExecutionMode = 'sandbox' | 'graph_api';
export type GroupPrivacy = 'Công khai' | 'Riêng tư';
export type PostMode = 'joined_groups' | 'selected_groups' | 'custom_group_ids';
export type PostDistribution = 'random' | 'custom';
export type PostResultStatus = 'success' | 'pending_approval' | 'failed' | 'skipped';
export type JobType =
  | 'check_accounts'
  | 'scan_pages'
  | 'scan_page_metrics'
  | 'scan_groups'
  | 'post_groups';
export type JobStatus = 'running' | 'completed' | 'stopped' | 'failed';

export interface Category {
  id: string;
  name: string;
  description: string;
  accountCount: number;
  pageCount: number;
  createdAt: string;
}

export interface Account {
  id: string;
  uid: string;
  name: string;
  categoryId: string;
  categoryName: string;
  status: AccountStatus;
  mode: ExecutionMode;
  hasToken: boolean;
  tokenPreview: string;
  pageCount: number;
  note: string;
  lastCheckedAt: string | null;
  createdAt: string;
}

export interface ManagedPage {
  id: string;
  pageId: string;
  accountId: string;
  accountUid: string;
  accountName: string;
  categoryId: string;
  categoryName: string;
  name: string;
  likes: number;
  followers: number;
  newFollowers: number;
  views: number;
  postInteractions: number;
  pageCreatedAt: string;
  note: string;
  groupScanProgress: string;
  groupScanResult: string;
  groupCount: number;
  postsToday: number;
  lastScannedAt: string | null;
  createdAt: string;
}

export interface PageGroup {
  id: string;
  groupId: string;
  pageDbId: string;
  fbPageId: string;
  pageName: string;
  name: string;
  memberCount: number;
  privacy: GroupPrivacy;
  requiresApproval: boolean;
  selectedForPost: boolean;
  scannedAt: string;
}

export interface PostTemplate {
  id: string;
  title: string;
  content: string;
  mediaUrl: string;
  linkUrl: string;
  categoryTag: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafetyConfig {
  delayMinSeconds: number;
  delayMaxSeconds: number;
  batchSize: number;
  batchCooldownSeconds: number;
  maxPostsPerPagePerDay: number;
  dedupeWindowHours: number;
  groupCooldownHours: number;
  maxConsecutiveErrors: number;
  requireUniqueSpintax: boolean;
}

export interface PostConfig {
  mode: PostMode;
  distribution: PostDistribution;
  maxGroupsPerPage: number;
  postsPerGroup: number;
  /** Legacy single delay (seconds); mapped to delayMin/Max when safety fields omitted */
  delaySeconds: number;
  customGroupIds: string[];
  templateId: string | null;
  inlineContent: string;
  mediaUrl: string;
  linkUrl: string;
  safety?: Partial<SafetyConfig>;
}

export interface PostLog {
  id: string;
  jobId: string;
  pageDbId: string;
  fbPageId: string;
  pageName: string;
  groupId: string;
  groupName: string;
  contentPreview: string;
  contentHash?: string;
  status: PostResultStatus;
  message: string;
  externalPostId: string | null;
  createdAt: string;
}

export interface JobRecord {
  id: string;
  type: JobType;
  status: JobStatus;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  summary: string;
  startedAt: string;
  finishedAt: string | null;
}

export interface AppSettings {
  executionMode: ExecutionMode;
  graphApiVersion: string;
  defaultDelaySeconds: number;
  defaultMaxPostsPerPagePerDay: number;
}

export interface PagePostRuntimeStatus {
  pageDbId: string;
  progress: string;
  result: string;
  done: number;
  target: number;
}

export type SSEEvent =
  | { event: 'connected'; data: { activeJobs: JobRecord[] } }
  | { event: 'job:started'; data: JobRecord }
  | {
      event: 'job:progress';
      data: {
        job: JobRecord;
        detail?: string;
        accountId?: string;
        pageDbId?: string;
        pageStatus?: PagePostRuntimeStatus;
        postLog?: PostLog;
      };
    }
  | { event: 'job:completed'; data: JobRecord }
  | { event: 'job:stopped'; data: JobRecord }
  | { event: 'job:failed'; data: JobRecord }
  | { event: 'data:changed'; data: { scope: 'categories' | 'accounts' | 'pages' | 'groups' | 'posts' | 'logs' } };
