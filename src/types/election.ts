export type UserRole = 'super_admin' | 'org_admin' | 'election_officer' | 'voter';
export type UserStatus = 'active' | 'inactive';
export type OrgType = 'Barangay' | 'SK' | 'School' | 'Cooperative' | 'Company' | 'Association';
export type ElectionStatus = 'draft' | 'published' | 'open' | 'closed' | 'archived';
export type CandidateStatus = 'approved' | 'pending' | 'withdrawn' | 'disqualified';
export type VoterApprovalStatus = 'pending' | 'approved' | 'rejected' | 'disabled';
export type LanguageCode = 'en' | 'ceb' | 'fil';

export interface UserProfile {
  id: string;
  uid: string;
  displayName: string;
  role: UserRole;
  organizationId?: string;
  status: UserStatus;
  avatarUrl?: string;
  voterNumber?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  emailVerified?: boolean;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  passwordHash?: string;
  rememberMe?: boolean;
  sessionTimeoutMinutes?: number;
  updatedAt?: string;
}

export interface Organization {
  id: string;
  name: string;
  type: OrgType;
  description?: string;
  address?: string;
  contactEmail?: string;
  logoUrl?: string;
  status: 'active' | 'inactive';
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface OrganizationMember {
  id: string;
  organizationId: string;
  userId: string;
  memberName: string;
  barangayZone?: string;
  status: 'active' | 'pending' | 'removed';
  joinedAt?: string;
}

export type OrganizationActivityCategory =
  | 'Sports Activity'
  | 'Feeding Program'
  | 'Clean-Up Drive'
  | 'Health & Medical'
  | 'Youth & Education'
  | 'Livelihood'
  | 'Other Activity';

export interface OrganizationActivity {
  id: string;
  organizationId: string;
  title: string;
  category: OrganizationActivityCategory | string;
  barangay: string;
  description?: string;
  scheduledDate?: string;
  status: 'open' | 'closed';
  createdBy?: string;
  createdAt?: string;
}

export interface OrganizationActivityVote {
  id: string;
  activityId: string;
  organizationId: string;
  userId: string;
  votedAt?: string;
}

export interface Election {
  id: string;
  organizationId: string;
  title: string;
  description?: string;
  bannerUrl?: string;
  status: ElectionStatus;
  startAt: string;
  endAt: string;
  allowQrVoting?: boolean;
  requireFaceVerification?: boolean;
  totalBallotsCast: number;
  invalidBallots: number;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Position {
  id: string;
  electionId: string;
  title: string;
  description?: string;
  maxWinners: number;
  sortOrder: number;
  createdAt?: string;
}

export interface Candidate {
  id: string;
  electionId: string;
  positionId: string;
  organizationId?: string;
  name: string;
  party?: string;
  ballotNumber: number;
  photoUrl?: string;
  posterUrl?: string;
  biography?: string;
  platform?: string;
  status: CandidateStatus;
  voteCount: number;
  createdAt?: string;
}

export interface VoterEligibility {
  id: string;
  voterId: string;
  electionId?: string;
  organizationId?: string;
  scopeLabel: string;
  createdAt?: string;
}

export interface VoterRecord {
  id: string;
  userId: string;
  organizationId: string;
  electionId: string;
  voterNumber: string;
  fullName: string;
  approvalStatus: VoterApprovalStatus;
  qrToken?: string;
  registeredAt?: string;
  approvedBy?: string;
  eligibilities?: VoterEligibility[];
}

export interface DashboardKpis {
  totalUsers: number;
  totalOrganizations: number;
  activeElections: number;
  totalCandidates: number;
  totalVoters: number;
  pendingVoters: number;
  approvedVoters: number;
  totalVotes: number;
}

export interface BallotLock {
  id: string;
  electionId: string;
  voterUid: string;
  receiptHash: string;
  castAt: string;
}

export interface VoteReceipt {
  electionId: string;
  electionTitle: string;
  receiptHash: string;
  castAt: string;
  selectionsSummary: { positionTitle: string; candidateNames: string[] }[];
}

export interface DebateEvent {
  id: string;
  electionId: string;
  title: string;
  scheduledAt: string;
  venue: string;
  streamUrl?: string;
  speakers?: string;
  status?: string;
  createdAt?: string;
}

export interface Announcement {
  id: string;
  electionId?: string;
  organizationId?: string;
  title: string;
  body: string;
  category?: string;
  authorName?: string;
  publishedAt: string;
}

export interface NotificationItem {
  id: string;
  recipientUid: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  channel?: string;
  createdAt?: string;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  targetType: string;
  targetId?: string;
  details?: string;
  deviceInfo?: string;
  createdAt: string;
}

export interface LoginHistoryItem {
  id: string;
  userId: string;
  email?: string;
  method: string;
  browser?: string;
  os?: string;
  deviceType?: string;
  status: 'success' | 'failed';
  createdAt: string;
}

export interface SystemSettings {
  siteName: string;
  tagline?: string;
  logoUrl?: string;
  maintenanceMode: boolean;
  accentTheme?: string;
  sessionTimeoutMinutes?: number;
  defaultLanguage?: LanguageCode;
  allowRegistration?: boolean;
  enableEmailNotifications?: boolean;
  lastBackupAt?: string;
  updatedAt?: string;
}

export interface AiElectionAnalysis {
  executiveSummary: string;
  turnoutAssessment: string;
  competitivenessInsights: string[];
  anomalyCheck: string;
  recommendations: string[];
}
