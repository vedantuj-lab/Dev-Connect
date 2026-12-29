export type ProfileVisibility = 'public' | 'private';
export type BlogStatus = 'draft' | 'published';
export type ProjectStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type ConnectionStatus = 'pending' | 'accepted' | 'declined';
export type NotificationType =
  | 'connection_request'
  | 'connection_accepted'
  | 'endorsement'
  | 'blog_published';

export interface DeveloperProfile {
  id: string;
  uid: string;
  username: string;
  displayName: string;
  headline?: string;
  bio?: string;
  location?: string;
  githubHandle?: string;
  githubUrl?: string;
  linkedinUrl?: string;
  websiteUrl?: string;
  avatarUrl?: string;
  skills: string[];
  interests?: string[];
  openToWork: boolean;
  visibility: ProfileVisibility;
  endorsementCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserSettings {
  uid: string;
  email: string;
  emailNotifications: boolean;
  connectionAlerts: boolean;
  endorsementAlerts: boolean;
  githubConnected: boolean;
  githubUsername?: string;
  updatedAt: string;
}

export interface PortfolioProject {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  summary: string;
  description?: string;
  repositoryUrl?: string;
  liveUrl?: string;
  imageUrl?: string;
  imagePublicId?: string;
  techStack: string[];
  status?: ProjectStatus;
  visibility: ProfileVisibility;
  featured: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TechnicalBlog {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  tags: string[];
  readingTimeMinutes: number;
  status: BlogStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionRecord {
  id: string;
  requesterId: string;
  requesterName: string;
  recipientId: string;
  recipientName: string;
  participants: [string, string];
  status: ConnectionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface EndorsementRecord {
  id: string;
  endorserId: string;
  endorserName: string;
  recipientId: string;
  skill: string;
  note?: string;
  visibility: 'public';
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  type: NotificationType;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface IntegrationCapabilityStatus {
  configured: boolean;
  mode: 'active' | 'unconfigured';
  missingEnvVars: string[];
  notes: string;
}

export interface PlatformCapabilities {
  service: string;
  stage: string;
  firebasePersistence: boolean;
  realtimeSocketIo: boolean;
  githubOAuth: IntegrationCapabilityStatus;
  cloudinary: IntegrationCapabilityStatus;
  postgresPrisma: IntegrationCapabilityStatus;
  jwtEmailAuth: IntegrationCapabilityStatus;
}

export interface ApiErrorResponse {
  error: string;
  code: string;
  missingEnvVars?: string[];
  details?: Record<string, string[]>;
}

export interface GitHubOAuthUser {
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
  bio: string | null;
  public_repos: number;
  followers: number;
}

export interface ProfileCompletionResult {
  score: number;
  completedCount: number;
  totalCount: number;
  missingFields: string[];
}

export interface UserSkillSummary {
  id: string;
  skillId: string;
  name: string;
  slug: string;
  category: string | null;
  proficiency: number;
  endorsementCount: number;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  emailVerified: boolean;
  username: string;
  displayName: string;
  headline: string | null;
  bio: string | null;
  location: string | null;
  interests: string[];
  githubHandle: string | null;
  githubUrl: string | null;
  linkedinUrl: string | null;
  websiteUrl: string | null;
  avatarUrl: string | null;
  avatarPublicId: string | null;
  openToWork: boolean;
  visibility: 'PUBLIC' | 'PRIVATE';
  githubLinked: boolean;
  skills: UserSkillSummary[];
  profileCompletion: ProfileCompletionResult;
  createdAt: string;
}

export interface AuthSessionResponse {
  user: AuthenticatedUser;
  csrfToken: string;
  expiresAt: string;
}

export interface PortfolioProjectRecord {
  id: string;
  ownerId: string;
  ownerUsername: string;
  ownerDisplayName: string;
  title: string;
  slug: string;
  summary: string;
  description: string | null;
  repositoryUrl: string | null;
  liveUrl: string | null;
  imageUrl: string | null;
  imagePublicId: string | null;
  techStack: string[];
  status: ProjectStatus;
  visibility: 'PUBLIC' | 'PRIVATE';
  featured: boolean;
  githubRepoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicArticleSummary {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  readingTimeMinutes: number;
  tags: string[];
  publishedAt: string | null;
}

export interface ProfileConnectionSummary {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  headline: string | null;
  avatarUrl: string | null;
}

export interface ProfileEndorsementSummary {
  id: string;
  endorserId: string;
  endorserUsername: string;
  endorserDisplayName: string;
  skillId?: string;
  skillName: string;
  note: string | null;
  createdAt: string;
}

export interface FullDeveloperProfile {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  headline: string | null;
  bio: string | null;
  location: string | null;
  interests: string[];
  githubHandle: string | null;
  githubUrl: string | null;
  linkedinUrl: string | null;
  websiteUrl: string | null;
  avatarUrl: string | null;
  avatarPublicId: string | null;
  openToWork: boolean;
  visibility: 'PUBLIC' | 'PRIVATE';
  skills: UserSkillSummary[];
  featuredProjects: PortfolioProjectRecord[];
  projects: PortfolioProjectRecord[];
  publishedArticles: PublicArticleSummary[];
  connections: ProfileConnectionSummary[];
  endorsements: ProfileEndorsementSummary[];
  connectionState?: DeveloperConnectionState;
  connectionId?: string | null;
  mutualConnections?: ProfileConnectionSummary[];
  profileCompletion: ProfileCompletionResult;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubRepoSummary {
  id: string;
  name: string;
  fullName: string;
  description: string | null;
  htmlUrl: string;
  homepage: string | null;
  topics: string[];
  language: string | null;
  stargazersCount: number;
  updatedAt: string;
  private: boolean;
}

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  width: number;
  height: number;
  format: string;
  bytes: number;
}

export interface BlogPostRecord {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorHeadline: string | null;
  authorAvatarUrl: string | null;
  title: string;
  slug: string;
  summary: string;
  content: string;
  tags: string[];
  readingTimeMinutes: number;
  status: 'DRAFT' | 'PUBLISHED';
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DiscoverySortOption = 'relevance' | 'recent' | 'alphabetical';

export type DeveloperConnectionState =
  | 'NONE'
  | 'SELF'
  | 'PENDING_SENT'
  | 'PENDING_RECEIVED'
  | 'ACCEPTED'
  | 'DECLINED';

export interface DeveloperFeaturedProjectSummary {
  id: string;
  title: string;
  slug: string;
  summary: string;
  techStack: string[];
  featured: boolean;
}

export interface DeveloperDirectoryCard {
  userId: string;
  username: string;
  displayName: string;
  headline: string | null;
  location: string | null;
  avatarUrl: string | null;
  openToWork: boolean;
  topSkills: string[];
  interests: string[];
  featuredProject: DeveloperFeaturedProjectSummary | null;
  connectionState: DeveloperConnectionState;
  joinedAt: string;
}

export interface PaginationMetadata {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface DeveloperDirectoryFacets {
  skills: string[];
  locations: string[];
  interests: string[];
}

export interface DeveloperDirectoryResponse {
  developers: DeveloperDirectoryCard[];
  pagination: PaginationMetadata;
  facets: DeveloperDirectoryFacets;
  sort: DiscoverySortOption;
}

export type RecommendationReasonType =
  | 'shared_skill'
  | 'complementary_skill'
  | 'shared_interest'
  | 'mutual_connection';

export interface RecommendationReason {
  type: RecommendationReasonType;
  label: string;
  items: string[];
}

export interface DeveloperRecommendation {
  developer: DeveloperDirectoryCard;
  score: number;
  reasons: RecommendationReason[];
  summary: string;
}

export interface NetworkingConnectionPeer {
  userId: string;
  username: string;
  displayName: string;
  headline: string | null;
  location: string | null;
  avatarUrl: string | null;
  topSkills: string[];
}

export interface NetworkingConnectionItem {
  id: string;
  requesterId: string;
  recipientId: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  direction: 'INCOMING' | 'OUTGOING';
  peer: NetworkingConnectionPeer;
  mutualConnections: ProfileConnectionSummary[];
  mutualCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionsOverviewResponse {
  accepted: NetworkingConnectionItem[];
  incoming: NetworkingConnectionItem[];
  sent: NetworkingConnectionItem[];
}

export interface EndorsementMutationResult {
  endorsement: ProfileEndorsementSummary;
  endorsementCount: number;
}

export type V1NotificationType =
  | 'CONNECTION_REQUEST'
  | 'CONNECTION_ACCEPTED'
  | 'ENDORSEMENT'
  | 'BLOG_PUBLISHED';

export interface PersistedNotificationRecord {
  id: string;
  recipientId: string;
  actorId: string;
  actorUsername: string;
  actorDisplayName: string;
  actorAvatarUrl: string | null;
  type: V1NotificationType;
  message: string;
  read: boolean;
  linkUrl: string;
  createdAt: string;
}

export interface NotificationsFeedResponse {
  notifications: PersistedNotificationRecord[];
  unreadCount: number;
}

export interface DashboardActivityItem {
  id: string;
  type: string;
  entityType: string;
  entityId: string;
  summary: string;
  linkUrl: string;
  createdAt: string;
}

export interface DashboardRelevantArticle {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  authorUsername: string;
  authorDisplayName: string;
  tags: string[];
  matchedTags: string[];
  readingTimeMinutes: number;
  publishedAt: string;
}

export interface PersonalizedDashboardResponse {
  profileCompletion: ProfileCompletionResult;
  stats: {
    totalProjects: number;
    publishedProjects: number;
    featuredProjects: number;
    publishedArticles: number;
    draftArticles: number;
    acceptedConnections: number;
    pendingIncomingConnections: number;
    receivedEndorsements: number;
    unreadNotifications: number;
  };
  recentActivity: DashboardActivityItem[];
  suggestedDevelopers: DeveloperRecommendation[];
  relevantArticles: DashboardRelevantArticle[];
  recentProjects: PortfolioProjectRecord[];
  recentArticles: BlogPostRecord[];
}
