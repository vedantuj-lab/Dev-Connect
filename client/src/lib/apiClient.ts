import type {
  ApiErrorResponse,
  AuthenticatedUser,
  AuthSessionResponse,
  BlogPostRecord,
  CloudinaryUploadResult,
  ConnectionsOverviewResponse,
  DeveloperConnectionState,
  DeveloperDirectoryResponse,
  DeveloperRecommendation,
  DiscoverySortOption,
  EndorsementMutationResult,
  FullDeveloperProfile,
  GitHubOAuthUser,
  GitHubRepoSummary,
  NetworkingConnectionItem,
  NotificationsFeedResponse,
  PersistedNotificationRecord,
  PersonalizedDashboardResponse,
  PlatformCapabilities,
  PortfolioProjectRecord,
  ProfileConnectionSummary,
  ProjectStatus,
  UserSkillSummary,
} from '../../../shared/src/types.ts';

export class ApiClientError extends Error {
  readonly code?: string;
  readonly missingEnvVars?: string[];
  readonly status?: number;
  readonly details?: Record<string, string[]>;

  constructor(
    message: string,
    opts?: {
      code?: string;
      missingEnvVars?: string[];
      status?: number;
      details?: Record<string, string[]>;
    },
  ) {
    super(message);
    this.code = opts?.code;
    this.missingEnvVars = opts?.missingEnvVars;
    this.status = opts?.status;
    this.details = opts?.details;
  }
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & ApiErrorResponse;
  if (!res.ok) {
    throw new ApiClientError(data.error || `Request failed (${res.status})`, {
      code: data.code,
      missingEnvVars: data.missingEnvVars,
      status: res.status,
      details: data.details,
    });
  }
  return data;
}

const RAW_API_URL = (import.meta.env?.VITE_API_URL || '').trim().replace(/\/+$/, '');
let memoryCsrfToken: string | null = null;

export function getApiBaseUrl(): string {
  return RAW_API_URL;
}

export function getApiOrigin(): string {
  if (RAW_API_URL) {
    try {
      return new URL(RAW_API_URL).origin;
    } catch {
      return typeof window !== 'undefined' ? window.location.origin : '';
    }
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export function apiUrl(path: string): string {
  return RAW_API_URL ? `${RAW_API_URL}${path}` : path;
}

export function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith('devconnect_csrf='));
  return match ? decodeURIComponent(match.split('=')[1] || '') : null;
}

function csrfHeaders(csrfToken?: string | null, includeJsonContentType = true): Record<string, string> {
  const headers: Record<string, string> = {
    'X-CSRF-Token': csrfToken || memoryCsrfToken || readCsrfCookie() || '',
  };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export async function fetchCapabilities(): Promise<PlatformCapabilities> {
  const res = await fetch(apiUrl('/api/capabilities'), { credentials: 'include' });
  return parseJsonOrThrow<PlatformCapabilities>(res);
}

export async function registerV1Account(payload: {
  displayName: string;
  username: string;
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch(apiUrl('/api/v1/auth/register'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<AuthSessionResponse>(res);
  memoryCsrfToken = data.csrfToken;
  return data;
}

export async function loginV1Account(payload: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch(apiUrl('/api/v1/auth/login'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<AuthSessionResponse>(res);
  memoryCsrfToken = data.csrfToken;
  return data;
}

export async function fetchCurrentAuthSession(): Promise<{
  user: AuthenticatedUser;
  csrfToken: string;
} | null> {
  const res = await fetch(apiUrl('/api/v1/auth/me'), {
    credentials: 'include',
  });
  if (res.status === 401 || res.status === 503) {
    memoryCsrfToken = null;
    return null;
  }
  const data = await parseJsonOrThrow<{ user: AuthenticatedUser; csrfToken: string }>(res);
  memoryCsrfToken = data.csrfToken;
  return data;
}

export async function logoutV1Session(csrfToken?: string | null): Promise<{ ok: boolean }> {
  const res = await fetch(apiUrl('/api/v1/auth/logout'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
  });
  const data = await parseJsonOrThrow<{ ok: boolean }>(res);
  memoryCsrfToken = null;
  return data;
}

export async function fetchV1GitHubOAuthUrl(): Promise<{ url: string }> {
  const res = await fetch(apiUrl('/api/v1/auth/github?mode=json'), {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  return parseJsonOrThrow<{ url: string }>(res);
}

export async function unlinkV1GitHubAccount(
  csrfToken?: string | null,
): Promise<{ ok: boolean; user: AuthenticatedUser }> {
  const res = await fetch(apiUrl('/api/v1/auth/github/unlink'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  return parseJsonOrThrow<{ ok: boolean; user: AuthenticatedUser }>(res);
}

export async function fetchV1Activities(): Promise<{
  activities: Array<{
    id: string;
    type: string;
    entityType: string;
    entityId: string;
    createdAt: string;
  }>;
}> {
  const res = await fetch(apiUrl('/api/v1/activity'), { credentials: 'include' });
  return parseJsonOrThrow(res);
}

// --- Profiles & Skills API (/api/v1/profiles) ---

export async function fetchV1Profile(identifier: string): Promise<FullDeveloperProfile | null> {
  const res = await fetch(apiUrl(`/api/v1/profiles/${encodeURIComponent(identifier)}`), {
    credentials: 'include',
  });
  if (res.status === 404 || res.status === 503) return null;
  const data = await parseJsonOrThrow<{ profile: FullDeveloperProfile }>(res);
  return data.profile;
}

export async function updateV1Profile(
  payload: {
    username: string;
    displayName: string;
    headline: string;
    bio: string;
    location: string;
    interests: string[];
    githubHandle: string;
    githubUrl: string;
    linkedinUrl: string;
    websiteUrl: string;
    openToWork: boolean;
    visibility: 'PUBLIC' | 'PRIVATE';
  },
  csrfToken?: string | null,
): Promise<FullDeveloperProfile> {
  const res = await fetch(apiUrl('/api/v1/profiles/me'), {
    method: 'PUT',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ profile: FullDeveloperProfile }>(res);
  return data.profile;
}

export async function uploadV1Avatar(
  file: File,
  csrfToken?: string | null,
): Promise<{ asset: CloudinaryUploadResult; profile: FullDeveloperProfile }> {
  const formData = new FormData();
  formData.append('image', file);
  const res = await fetch(apiUrl('/api/v1/profiles/me/avatar'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
    body: formData,
  });
  return parseJsonOrThrow(res);
}

export async function addV1Skill(
  payload: { name: string; category?: string; proficiency?: number },
  csrfToken?: string | null,
): Promise<UserSkillSummary[]> {
  const res = await fetch(apiUrl('/api/v1/profiles/me/skills'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ skills: UserSkillSummary[] }>(res);
  return data.skills;
}

export async function removeV1Skill(
  skillId: string,
  csrfToken?: string | null,
): Promise<UserSkillSummary[]> {
  const res = await fetch(apiUrl(`/api/v1/profiles/me/skills/${encodeURIComponent(skillId)}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  const data = await parseJsonOrThrow<{ skills: UserSkillSummary[] }>(res);
  return data.skills;
}

// --- Projects & Portfolio API (/api/v1/projects) ---

export async function listV1Projects(params?: {
  tech?: string;
  featured?: boolean;
  mine?: boolean;
  ownerId?: string;
  status?: ProjectStatus;
}): Promise<PortfolioProjectRecord[]> {
  const search = new URLSearchParams();
  if (params?.tech) search.set('tech', params.tech);
  if (params?.featured) search.set('featured', 'true');
  if (params?.mine) search.set('mine', 'true');
  if (params?.ownerId) search.set('ownerId', params.ownerId);
  if (params?.status) search.set('status', params.status);

  const qs = search.toString();
  const res = await fetch(apiUrl(`/api/v1/projects${qs ? `?${qs}` : ''}`), {
    credentials: 'include',
  });
  const data = await parseJsonOrThrow<{ projects: PortfolioProjectRecord[] }>(res);
  return data.projects;
}

export async function fetchV1Project(id: string): Promise<PortfolioProjectRecord> {
  const res = await fetch(apiUrl(`/api/v1/projects/${encodeURIComponent(id)}`), {
    credentials: 'include',
  });
  const data = await parseJsonOrThrow<{ project: PortfolioProjectRecord }>(res);
  return data.project;
}

export interface ProjectPayload {
  title: string;
  summary: string;
  description: string;
  repositoryUrl: string;
  liveUrl: string;
  imageUrl?: string;
  imagePublicId?: string;
  techStack: string[];
  status: ProjectStatus;
  visibility: 'PUBLIC' | 'PRIVATE';
  featured: boolean;
}

export async function createV1Project(
  payload: ProjectPayload,
  csrfToken?: string | null,
): Promise<PortfolioProjectRecord> {
  const res = await fetch(apiUrl('/api/v1/projects'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ project: PortfolioProjectRecord }>(res);
  return data.project;
}

export async function updateV1Project(
  id: string,
  payload: ProjectPayload,
  csrfToken?: string | null,
): Promise<PortfolioProjectRecord> {
  const res = await fetch(apiUrl(`/api/v1/projects/${encodeURIComponent(id)}`), {
    method: 'PUT',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ project: PortfolioProjectRecord }>(res);
  return data.project;
}

export async function toggleV1ProjectFeatured(
  id: string,
  featured: boolean,
  csrfToken?: string | null,
): Promise<PortfolioProjectRecord> {
  const res = await fetch(apiUrl(`/api/v1/projects/${encodeURIComponent(id)}/feature`), {
    method: 'PATCH',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ featured }),
  });
  const data = await parseJsonOrThrow<{ project: PortfolioProjectRecord }>(res);
  return data.project;
}

export async function uploadV1Image(
  file: File,
  kind: 'avatar' | 'project' = 'project',
  csrfToken?: string | null,
): Promise<CloudinaryUploadResult> {
  const formData = new FormData();
  formData.append('image', file);
  const res = await fetch(apiUrl(`/api/v1/uploads/image?kind=${kind}`), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
    body: formData,
  });
  const data = await parseJsonOrThrow<{ asset: CloudinaryUploadResult }>(res);
  return data.asset;
}

export async function uploadV1ProjectImage(
  projectId: string,
  file: File,
  csrfToken?: string | null,
): Promise<{ asset: CloudinaryUploadResult; project: PortfolioProjectRecord }> {
  const formData = new FormData();
  formData.append('image', file);
  const res = await fetch(apiUrl(`/api/v1/projects/${encodeURIComponent(projectId)}/image`), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
    body: formData,
  });
  return parseJsonOrThrow(res);
}

export async function deleteV1Project(
  id: string,
  csrfToken?: string | null,
): Promise<{ ok: boolean }> {
  const res = await fetch(apiUrl(`/api/v1/projects/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  return parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function fetchGitHubRepositories(
  username?: string,
): Promise<GitHubRepoSummary[]> {
  const qs = username?.trim() ? `?username=${encodeURIComponent(username.trim())}` : '';
  const res = await fetch(apiUrl(`/api/v1/github/repositories${qs}`), {
    credentials: 'include',
  });
  const data = await parseJsonOrThrow<{ repositories: GitHubRepoSummary[] }>(res);
  return data.repositories;
}

export async function importGitHubRepositoryAsDraft(
  repo: GitHubRepoSummary,
  csrfToken?: string | null,
): Promise<PortfolioProjectRecord> {
  const res = await fetch(apiUrl('/api/v1/projects/import-github'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({
      githubRepoId: repo.id,
      name: repo.name,
      description: repo.description,
      htmlUrl: repo.htmlUrl,
      homepage: repo.homepage,
      topics: repo.topics,
      language: repo.language,
    }),
  });
  const data = await parseJsonOrThrow<{ project: PortfolioProjectRecord }>(res);
  return data.project;
}

// --- Technical Blogs API (/api/v1/blogs) ---

export interface BlogPayload {
  title: string;
  slug?: string;
  summary: string;
  content: string;
  tags: string[];
  status: 'DRAFT' | 'PUBLISHED';
}

export async function listV1Blogs(params?: {
  q?: string;
  tag?: string;
  authorId?: string;
  mine?: boolean;
  status?: 'DRAFT' | 'PUBLISHED';
}): Promise<BlogPostRecord[]> {
  const search = new URLSearchParams();
  if (params?.q?.trim()) search.set('q', params.q.trim());
  if (params?.tag?.trim()) search.set('tag', params.tag.trim());
  if (params?.authorId?.trim()) search.set('authorId', params.authorId.trim());
  if (params?.mine) search.set('mine', 'true');
  if (params?.status) search.set('status', params.status);

  const qs = search.toString();
  const res = await fetch(apiUrl(`/api/v1/blogs${qs ? `?${qs}` : ''}`), {
    credentials: 'include',
  });
  const data = await parseJsonOrThrow<{ blogs: BlogPostRecord[] }>(res);
  return data.blogs;
}

export async function fetchV1Blog(idOrSlug: string): Promise<BlogPostRecord> {
  const res = await fetch(apiUrl(`/api/v1/blogs/${encodeURIComponent(idOrSlug)}`), {
    credentials: 'include',
  });
  const data = await parseJsonOrThrow<{ blog: BlogPostRecord }>(res);
  return data.blog;
}

export async function createV1Blog(
  payload: BlogPayload,
  csrfToken?: string | null,
): Promise<BlogPostRecord> {
  const res = await fetch(apiUrl('/api/v1/blogs'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ blog: BlogPostRecord }>(res);
  return data.blog;
}

export async function updateV1Blog(
  id: string,
  payload: BlogPayload,
  csrfToken?: string | null,
): Promise<BlogPostRecord> {
  const res = await fetch(apiUrl(`/api/v1/blogs/${encodeURIComponent(id)}`), {
    method: 'PUT',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ blog: BlogPostRecord }>(res);
  return data.blog;
}

export async function setV1BlogStatus(
  id: string,
  status: 'DRAFT' | 'PUBLISHED',
  csrfToken?: string | null,
): Promise<BlogPostRecord> {
  const res = await fetch(apiUrl(`/api/v1/blogs/${encodeURIComponent(id)}/publish`), {
    method: 'PATCH',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ status }),
  });
  const data = await parseJsonOrThrow<{ blog: BlogPostRecord }>(res);
  return data.blog;
}

export async function deleteV1Blog(
  id: string,
  csrfToken?: string | null,
): Promise<{ ok: boolean }> {
  const res = await fetch(apiUrl(`/api/v1/blogs/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  return parseJsonOrThrow<{ ok: boolean }>(res);
}

// --- Developer Discovery & Recommendations API (/api/v1/developers) ---

export async function searchV1Developers(params?: {
  q?: string;
  skill?: string;
  location?: string;
  interest?: string;
  openToWork?: boolean;
  sort?: DiscoverySortOption;
  page?: number;
  limit?: number;
}): Promise<DeveloperDirectoryResponse> {
  const search = new URLSearchParams();
  if (params?.q?.trim()) search.set('q', params.q.trim());
  if (params?.skill?.trim()) search.set('skill', params.skill.trim());
  if (params?.location?.trim()) search.set('location', params.location.trim());
  if (params?.interest?.trim()) search.set('interest', params.interest.trim());
  if (params?.openToWork) search.set('openToWork', 'true');
  if (params?.sort) search.set('sort', params.sort);
  if (params?.page) search.set('page', String(params.page));
  if (params?.limit) search.set('limit', String(params.limit));

  const qs = search.toString();
  const res = await fetch(apiUrl(`/api/v1/developers${qs ? `?${qs}` : ''}`), {
    credentials: 'include',
  });
  return parseJsonOrThrow<DeveloperDirectoryResponse>(res);
}

export async function fetchV1DeveloperRecommendations(
  limit = 4,
): Promise<DeveloperRecommendation[]> {
  const res = await fetch(apiUrl(`/api/v1/developers/recommendations?limit=${limit}`), {
    credentials: 'include',
  });
  if (res.status === 401 || res.status === 503) return [];
  const data = await parseJsonOrThrow<{ recommendations: DeveloperRecommendation[] }>(res);
  return data.recommendations;
}

export async function sendV1ConnectionRequest(
  recipientId: string,
  csrfToken?: string | null,
): Promise<{ connectionId: string; status: DeveloperConnectionState }> {
  const res = await fetch(apiUrl('/api/v1/connections/request'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ recipientId }),
  });
  return parseJsonOrThrow<{ connectionId: string; status: DeveloperConnectionState }>(res);
}

// --- Professional Networking & Endorsements API (/api/v1/connections, /api/v1/endorsements) ---

export async function fetchV1Connections(): Promise<ConnectionsOverviewResponse> {
  const res = await fetch(apiUrl('/api/v1/connections'), { credentials: 'include' });
  return parseJsonOrThrow<ConnectionsOverviewResponse>(res);
}

export async function fetchV1MutualConnections(
  targetUserId: string,
): Promise<ProfileConnectionSummary[]> {
  const res = await fetch(apiUrl(`/api/v1/connections/mutual/${encodeURIComponent(targetUserId)}`), {
    credentials: 'include',
  });
  const data = await parseJsonOrThrow<{ mutualConnections: ProfileConnectionSummary[] }>(res);
  return data.mutualConnections;
}

export async function createV1Connection(
  recipientId: string,
  csrfToken?: string | null,
): Promise<{ connection: NetworkingConnectionItem; status: DeveloperConnectionState }> {
  const res = await fetch(apiUrl('/api/v1/connections'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ recipientId }),
  });
  return parseJsonOrThrow<{ connection: NetworkingConnectionItem; status: DeveloperConnectionState }>(
    res,
  );
}

export async function acceptV1Connection(
  connectionId: string,
  csrfToken?: string | null,
): Promise<NetworkingConnectionItem> {
  const res = await fetch(apiUrl(`/api/v1/connections/${encodeURIComponent(connectionId)}/accept`), {
    method: 'PATCH',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  const data = await parseJsonOrThrow<{ connection: NetworkingConnectionItem }>(res);
  return data.connection;
}

export async function rejectV1Connection(
  connectionId: string,
  csrfToken?: string | null,
): Promise<{ id: string; status: 'DECLINED' }> {
  const res = await fetch(apiUrl(`/api/v1/connections/${encodeURIComponent(connectionId)}/reject`), {
    method: 'PATCH',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  return parseJsonOrThrow<{ id: string; status: 'DECLINED' }>(res);
}

export async function removeV1Connection(
  connectionId: string,
  csrfToken?: string | null,
): Promise<{ ok: boolean }> {
  const res = await fetch(apiUrl(`/api/v1/connections/${encodeURIComponent(connectionId)}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  return parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function createV1Endorsement(
  payload: { recipientId: string; skillId: string; note?: string },
  csrfToken?: string | null,
): Promise<EndorsementMutationResult> {
  const res = await fetch(apiUrl('/api/v1/endorsements'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<EndorsementMutationResult>(res);
}

export async function removeV1Endorsement(
  endorsementId: string,
  csrfToken?: string | null,
): Promise<{ ok: boolean; id: string; recipientId: string; skillId: string; endorsementCount: number }> {
  const res = await fetch(apiUrl(`/api/v1/endorsements/${encodeURIComponent(endorsementId)}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  return parseJsonOrThrow<{
    ok: boolean;
    id: string;
    recipientId: string;
    skillId: string;
    endorsementCount: number;
  }>(res);
}

// --- Real-Time & Persisted Notifications + Personalized Dashboard ---

export async function fetchV1Notifications(limit = 40): Promise<NotificationsFeedResponse> {
  const res = await fetch(apiUrl(`/api/v1/notifications?limit=${limit}`), { credentials: 'include' });
  return parseJsonOrThrow<NotificationsFeedResponse>(res);
}

export async function markV1NotificationRead(
  notificationId: string,
  csrfToken?: string | null,
): Promise<{ notification: PersistedNotificationRecord; unreadCount: number }> {
  const res = await fetch(apiUrl(`/api/v1/notifications/${encodeURIComponent(notificationId)}/read`), {
    method: 'PATCH',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  return parseJsonOrThrow<{ notification: PersistedNotificationRecord; unreadCount: number }>(res);
}

export async function markAllV1NotificationsRead(
  csrfToken?: string | null,
): Promise<{ updatedCount: number; unreadCount: number }> {
  const res = await fetch(apiUrl('/api/v1/notifications/read-all'), {
    method: 'PATCH',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  return parseJsonOrThrow<{ updatedCount: number; unreadCount: number }>(res);
}

export async function fetchV1Dashboard(): Promise<PersonalizedDashboardResponse> {
  const res = await fetch(apiUrl('/api/v1/dashboard'), { credentials: 'include' });
  return parseJsonOrThrow<PersonalizedDashboardResponse>(res);
}

// --- Legacy helper endpoints ---

export async function fetchGitHubOAuthUrl(): Promise<{ url: string }> {
  return fetchV1GitHubOAuthUrl();
}

export async function fetchGitHubStatus(): Promise<{ connected: boolean }> {
  const res = await fetch(apiUrl('/api/auth/github/status'), { credentials: 'include' });
  return parseJsonOrThrow<{ connected: boolean }>(res);
}

export async function fetchGitHubProfile(): Promise<GitHubOAuthUser> {
  const res = await fetch(apiUrl('/api/auth/github/profile'), { credentials: 'include' });
  return parseJsonOrThrow<GitHubOAuthUser>(res);
}

export async function disconnectGitHubOAuth(csrfToken?: string | null): Promise<{ ok: boolean }> {
  const res = await fetch(apiUrl('/api/auth/github/logout'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken, false),
  });
  return parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function requestCloudinarySignature(
  folder = 'devconnect',
  csrfToken?: string | null,
): Promise<unknown> {
  const res = await fetch(apiUrl('/api/uploads/cloudinary-signature'), {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ folder }),
  });
  return parseJsonOrThrow(res);
}
