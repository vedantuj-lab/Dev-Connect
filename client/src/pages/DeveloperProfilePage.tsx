import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Award,
  CheckCircle2,
  ExternalLink,
  Github,
  Globe,
  Linkedin,
  MapPin,
  Star,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { FullDeveloperProfile } from '../../../shared/src/types.ts';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { Input } from '../components/ui/Input.tsx';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../components/ui/StateViews.tsx';
import { useSocketConnection } from '../hooks/useSocket.ts';
import {
  acceptV1Connection,
  createV1Connection,
  createV1Endorsement,
  fetchV1Profile,
  rejectV1Connection,
  removeV1Connection,
  removeV1Endorsement,
} from '../lib/apiClient.ts';
import {
  endorseDeveloperSkill,
  getDeveloperProfile,
  listBlogs,
  listConnections,
  listEndorsements,
  listProjects,
  sendConnectionRequest,
} from '../lib/firestoreService.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

const FALLBACK_AVATAR = '/src/assets/images/avatar_lead_engineer_1798377113809.jpg';

function safeExternalUrl(url: string | null | undefined): string | null {
  if (!url || !url.trim()) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export function DeveloperProfilePage() {
  const { uid: routeUid } = useParams<{ uid?: string }>();
  const { firebaseUser, sessionUser, profile: currentProfile } = useAuthStore();
  const { emitNotification } = useSocketConnection();

  const targetIdentifier = routeUid || sessionUser?.username || sessionUser?.id || firebaseUser?.uid;
  const isOwnV1Profile = Boolean(
    sessionUser && (!routeUid || routeUid === sessionUser.id || routeUid === sessionUser.username),
  );

  const [endorseModalSkill, setEndorseModalSkill] = useState<string | null>(null);
  const [endorseNote, setEndorseNote] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const v1ProfileQuery = useQuery({
    queryKey: ['v1Profile', targetIdentifier],
    queryFn: () => fetchV1Profile(targetIdentifier!),
    enabled: Boolean(targetIdentifier),
    retry: false,
  });

  const firestoreTargetUid = routeUid || firebaseUser?.uid;
  const isOwnFirestoreProfile = Boolean(
    firebaseUser?.uid && firestoreTargetUid === firebaseUser.uid,
  );

  const fsProfileQuery = useQuery({
    queryKey: ['developerProfile', firestoreTargetUid],
    queryFn: () => getDeveloperProfile(firestoreTargetUid!),
    enabled: Boolean(firestoreTargetUid && v1ProfileQuery.isFetched && !v1ProfileQuery.data),
  });

  const projectsQuery = useQuery({
    queryKey: ['projects', firebaseUser?.uid],
    queryFn: () => listProjects(firebaseUser?.uid),
    enabled: Boolean(firestoreTargetUid && !v1ProfileQuery.data),
  });

  const blogsQuery = useQuery({
    queryKey: ['blogs', firebaseUser?.uid],
    queryFn: () => listBlogs(firebaseUser?.uid),
    enabled: Boolean(firestoreTargetUid && !v1ProfileQuery.data),
  });

  const endorsementsQuery = useQuery({
    queryKey: ['endorsements', firestoreTargetUid],
    queryFn: () => listEndorsements(firestoreTargetUid!),
    enabled: Boolean(firestoreTargetUid && !v1ProfileQuery.data),
  });

  const connectionsQuery = useQuery({
    queryKey: ['connections', firebaseUser?.uid],
    queryFn: () => listConnections(firebaseUser!.uid),
    enabled: Boolean(firebaseUser?.uid && !v1ProfileQuery.data),
  });

  const connectMutation = useMutation({
    mutationFn: async () => {
      if (!currentProfile || !fsProfileQuery.data) throw new Error('Sign in to connect.');
      await sendConnectionRequest(currentProfile, fsProfileQuery.data);
      emitNotification({
        recipientId: fsProfileQuery.data.uid,
        actorId: currentProfile.uid,
        actorName: currentProfile.displayName,
        type: 'connection_request',
        message: `${currentProfile.displayName} sent you a connection request.`,
      });
    },
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['connections'] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Failed to send request'),
  });

  const endorseMutation = useMutation({
    mutationFn: async () => {
      if (!currentProfile || !fsProfileQuery.data || !endorseModalSkill) {
        throw new Error('Sign in to endorse skills.');
      }
      await endorseDeveloperSkill(currentProfile, fsProfileQuery.data.uid, endorseModalSkill, endorseNote);
      emitNotification({
        recipientId: fsProfileQuery.data.uid,
        actorId: currentProfile.uid,
        actorName: currentProfile.displayName,
        type: 'endorsement',
        message: `${currentProfile.displayName} endorsed you for ${endorseModalSkill}.`,
      });
    },
    onSuccess: () => {
      setEndorseModalSkill(null);
      setEndorseNote('');
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['endorsements', firestoreTargetUid] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Failed to endorse skill'),
  });

  if (!targetIdentifier) {
    return (
      <EmptyState
        title="Sign in to view your developer profile"
        description="Or browse public engineers in Developer Discovery."
        action={
          <Link to="/discover">
            <Button variant="primary">Explore Developers</Button>
          </Link>
        }
      />
    );
  }

  if (v1ProfileQuery.isLoading) {
    return <LoadingState label="Loading developer profile..." />;
  }

  // Render full PostgreSQL / v1 profile when available
  if (v1ProfileQuery.data) {
    return (
      <FullV1ProfileView
        profile={v1ProfileQuery.data}
        isOwnProfile={isOwnV1Profile}
      />
    );
  }

  // Fallback for authenticated sessionUser if profile endpoint returned null
  if (isOwnV1Profile && sessionUser && !firebaseUser) {
    const synthesized: FullDeveloperProfile = {
      id: sessionUser.id,
      userId: sessionUser.id,
      username: sessionUser.username,
      displayName: sessionUser.displayName,
      headline: sessionUser.headline,
      bio: sessionUser.bio,
      location: sessionUser.location,
      interests: sessionUser.interests,
      githubHandle: sessionUser.githubHandle,
      githubUrl: sessionUser.githubUrl,
      linkedinUrl: sessionUser.linkedinUrl,
      websiteUrl: sessionUser.websiteUrl,
      avatarUrl: sessionUser.avatarUrl,
      avatarPublicId: sessionUser.avatarPublicId,
      openToWork: sessionUser.openToWork,
      visibility: sessionUser.visibility,
      skills: sessionUser.skills,
      featuredProjects: [],
      projects: [],
      publishedArticles: [],
      connections: [],
      endorsements: [],
      profileCompletion: sessionUser.profileCompletion,
      createdAt: sessionUser.createdAt,
      updatedAt: sessionUser.createdAt,
    };
    return <FullV1ProfileView profile={synthesized} isOwnProfile={true} />;
  }

  if (fsProfileQuery.isLoading) {
    return <LoadingState label="Loading developer profile..." />;
  }

  if (v1ProfileQuery.error && !fsProfileQuery.data) {
    return <ErrorState message={v1ProfileQuery.error.message} />;
  }

  if (fsProfileQuery.error) {
    return <ErrorState message={fsProfileQuery.error.message} />;
  }

  const dev = fsProfileQuery.data;
  if (!dev) {
    return (
      <EmptyState
        title="Developer profile not found"
        description="This profile may be private or does not exist yet."
        action={
          <Link to="/discover">
            <Button variant="secondary">Back to Discovery</Button>
          </Link>
        }
      />
    );
  }

  const devProjects = (projectsQuery.data ?? []).filter((p) => p.ownerId === dev.uid);
  const featuredDevProjects = devProjects.filter((p) => p.featured);
  const devBlogs = (blogsQuery.data ?? []).filter(
    (b) => b.authorId === dev.uid && (isOwnFirestoreProfile || b.status === 'published'),
  );
  const endorsements = endorsementsQuery.data ?? [];
  const existingConnection = (connectionsQuery.data ?? []).find((c) =>
    c.participants.includes(dev.uid),
  );
  const ghHref = safeExternalUrl(
    dev.githubUrl || (dev.githubHandle ? `https://github.com/${dev.githubHandle}` : null),
  );
  const liHref = safeExternalUrl(dev.linkedinUrl);
  const webHref = safeExternalUrl(dev.websiteUrl);

  return (
    <div className="space-y-8">
      {actionError && <ErrorState message={actionError} />}

      <Card className="bg-[#111827]/75 border-white/10 flex flex-col md:flex-row md:items-start justify-between gap-6">
        <div className="flex flex-col sm:flex-row items-start gap-5">
          <img
            src={dev.avatarUrl || FALLBACK_AVATAR}
            alt={dev.displayName}
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.src = FALLBACK_AVATAR;
            }}
            className="h-24 w-24 sm:h-28 sm:w-28 rounded-2xl object-cover border border-white/15 bg-[#0B1020] shrink-0"
          />
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF]">
                {dev.displayName}
              </h2>
              <span className="font-mono text-xs text-[#A1A1AA]">@{dev.username}</span>
            </div>
            {dev.headline && <p className="text-sm sm:text-base text-[#FFFFFF]/90">{dev.headline}</p>}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#A1A1AA]">
              {dev.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#4F8CFF]" />
                  {dev.location}
                </span>
              )}
              {dev.openToWork && (
                <>
                  {dev.location && <span aria-hidden="true">·</span>}
                  <span className="text-[#8B5CF6] font-medium">Open to opportunities</span>
                </>
              )}
            </div>
            {(ghHref || liHref || webHref) && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                {ghHref && (
                  <a
                    href={ghHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B1020]/85 px-3 py-1.5 font-medium text-[#FFFFFF] hover:border-[#4F8CFF]/50 hover:text-[#4F8CFF] transition-colors"
                  >
                    <Github className="h-3.5 w-3.5" />
                    GitHub
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                )}
                {liHref && (
                  <a
                    href={liHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B1020]/85 px-3 py-1.5 font-medium text-[#FFFFFF] hover:border-[#4F8CFF]/50 hover:text-[#4F8CFF] transition-colors"
                  >
                    <Linkedin className="h-3.5 w-3.5" />
                    LinkedIn
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                )}
                {webHref && (
                  <a
                    href={webHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B1020]/85 px-3 py-1.5 font-medium text-[#FFFFFF] hover:border-[#4F8CFF]/50 hover:text-[#4F8CFF] transition-colors"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Website
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                )}
              </div>
            )}
            {dev.bio && (
              <p className="text-sm text-[#A1A1AA] leading-relaxed max-w-2xl pt-1">{dev.bio}</p>
            )}
            {dev.interests && dev.interests.length > 0 && (
              <p className="text-xs text-[#A1A1AA] pt-0.5">
                Interests: <span className="text-[#FFFFFF]">{dev.interests.join(' · ')}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {isOwnFirestoreProfile ? (
            <Link to="/profile/edit">
              <Button variant="light" size="sm">
                Edit Profile
              </Button>
            </Link>
          ) : firebaseUser ? (
            existingConnection ? (
              <Link to="/connections">
                <Button variant="secondary" size="sm">
                  {existingConnection.status === 'accepted'
                    ? 'Connected'
                    : `Request ${existingConnection.status}`}
                </Button>
              </Link>
            ) : (
              <Button
                variant="light"
                size="sm"
                loading={connectMutation.isPending}
                onClick={() => connectMutation.mutate()}
              >
                Connect
              </Button>
            )
          ) : (
            <Link to="/login">
              <Button variant="light" size="sm">
                Sign in to Connect
              </Button>
            </Link>
          )}
        </div>
      </Card>

      {/* Skills & Endorsements */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
            Skills & Peer Endorsements
          </h3>
          <span className="font-mono text-xs text-[#A1A1AA] tabular-nums">
            {endorsements.length} endorsements
          </span>
        </div>

        {dev.skills.length === 0 ? (
          <p className="text-sm text-[#A1A1AA]">No skills added yet.</p>
        ) : (
          <div className="divide-y divide-white/10">
            {dev.skills.map((skill) => {
              const count = endorsements.filter(
                (e) => e.skill.toLowerCase() === skill.toLowerCase(),
              ).length;
              return (
                <div key={skill} className="py-3.5 flex items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm font-medium text-[#FFFFFF]">{skill}</span>
                    <span className="rounded-md border border-white/10 bg-[#0B1020] px-2.5 py-0.5 font-mono text-xs text-[#A1A1AA] tabular-nums">
                      {count} {count === 1 ? 'endorsement' : 'endorsements'}
                    </span>
                  </div>
                  {!isOwnFirestoreProfile && firebaseUser && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setEndorseModalSkill(skill)}
                    >
                      <Award className="h-3.5 w-3.5 text-[#8B5CF6]" />
                      Endorse
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Featured & Portfolio Projects + Articles */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
              {featuredDevProjects.length > 0 ? 'Featured & Portfolio Projects' : 'Portfolio Projects'}
            </h3>
            <Link to="/portfolio" className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors">
              View All →
            </Link>
          </div>
          {devProjects.length === 0 ? (
            <p className="text-sm text-[#A1A1AA]">No public portfolio projects listed yet.</p>
          ) : (
            <div className="space-y-3">
              {devProjects.map((project) => (
                <div
                  key={project.id}
                  className="glass-interactive rounded-xl border border-white/10 bg-[#0B1020]/80 p-4 space-y-2"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-[#FFFFFF]">{project.title}</p>
                    {project.featured && (
                      <span className="text-xs font-medium text-[#8B5CF6]">Featured</span>
                    )}
                  </div>
                  <p className="text-xs text-[#A1A1AA] leading-relaxed">{project.summary}</p>
                  {project.techStack.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {project.techStack.map((tech) => (
                        <span
                          key={tech}
                          className="rounded-md border border-white/10 bg-[#111827] px-2 py-0.5 font-mono text-[11px] text-[#A1A1AA]"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
              Technical Articles
            </h3>
            <Link to="/blogs" className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors">
              All Blogs →
            </Link>
          </div>
          {devBlogs.length === 0 ? (
            <p className="text-sm text-[#A1A1AA]">No published technical articles yet.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {devBlogs.map((blog) => (
                <div key={blog.id} className="py-3.5 space-y-1.5">
                  <Link
                    to={`/blogs/${blog.id}`}
                    className="text-sm font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors"
                  >
                    {blog.title}
                  </Link>
                  <p className="text-xs text-[#A1A1AA] line-clamp-2">{blog.excerpt}</p>
                  <p className="text-xs text-[#A1A1AA]/80 font-mono tabular-nums">
                    {blog.readingTimeMinutes} min read
                    {blog.tags.length > 0 ? ` · ${blog.tags.join(' · ')}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Dialog
        open={Boolean(endorseModalSkill)}
        onClose={() => setEndorseModalSkill(null)}
        title={`Endorse ${endorseModalSkill || ''}`}
        description={`Confirm your endorsement for ${dev.displayName}'s experience with ${endorseModalSkill}.`}
      >
        <div className="space-y-4">
          <Input
            label="Optional Context Note"
            placeholder="Collaborated on TypeScript microservices architecture"
            value={endorseNote}
            onChange={(e) => setEndorseNote(e.target.value)}
            maxLength={280}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={() => setEndorseModalSkill(null)}>
              Cancel
            </Button>
            <Button
              variant="light"
              loading={endorseMutation.isPending}
              onClick={() => endorseMutation.mutate()}
            >
              Submit Endorsement
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function FullV1ProfileView({
  profile,
  isOwnProfile,
}: {
  profile: FullDeveloperProfile;
  isOwnProfile: boolean;
}) {
  const { sessionUser, csrfToken } = useAuthStore();
  const { emitNotification } = useSocketConnection();

  const [endorseTarget, setEndorseTarget] = useState<{ skillId: string; name: string } | null>(
    null,
  );
  const [endorseNote, setEndorseNote] = useState('');
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const ghHref = safeExternalUrl(profile.githubUrl);
  const liHref = safeExternalUrl(profile.linkedinUrl);
  const webHref = safeExternalUrl(profile.websiteUrl);
  const showcaseProjects =
    profile.featuredProjects.length > 0 ? profile.featuredProjects : profile.projects.slice(0, 4);
  const mutualConnections = profile.mutualConnections ?? [];
  const connState = profile.connectionState ?? (isOwnProfile ? 'SELF' : 'NONE');
  const isConnectedPeer = !isOwnProfile && connState === 'ACCEPTED';

  const invalidateProfileNetworking = () => {
    void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Connections'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
    void queryClient.invalidateQueries({ queryKey: ['v1DeveloperRecommendations'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['v1Notifications'] });
  };

  const v1ConnectMutation = useMutation({
    mutationFn: async () => {
      const res = await createV1Connection(profile.userId, csrfToken);
      if (sessionUser) {
        emitNotification({
          recipientId: profile.userId,
          actorId: sessionUser.id,
          actorName: sessionUser.displayName,
          type: 'connection_request',
          message: `${sessionUser.displayName} sent you a connection request.`,
        });
      }
      return res;
    },
    onSuccess: () => {
      setActionError(null);
      setActionSuccess(`Connection request sent to ${profile.displayName}.`);
      invalidateProfileNetworking();
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to send connection request.');
    },
  });

  const v1AcceptMutation = useMutation({
    mutationFn: async () => {
      if (!profile.connectionId) throw new Error('Connection request not found.');
      const res = await acceptV1Connection(profile.connectionId, csrfToken);
      if (sessionUser) {
        emitNotification({
          recipientId: profile.userId,
          actorId: sessionUser.id,
          actorName: sessionUser.displayName,
          type: 'connection_accepted',
          message: `${sessionUser.displayName} accepted your connection request.`,
        });
      }
      return res;
    },
    onSuccess: () => {
      setActionError(null);
      setActionSuccess(`You are now connected with ${profile.displayName}.`);
      invalidateProfileNetworking();
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to accept connection request.');
    },
  });

  const v1RejectMutation = useMutation({
    mutationFn: async () => {
      if (!profile.connectionId) throw new Error('Connection request not found.');
      return rejectV1Connection(profile.connectionId, csrfToken);
    },
    onSuccess: () => {
      setActionError(null);
      setActionSuccess(`Declined connection request from ${profile.displayName}.`);
      invalidateProfileNetworking();
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to decline connection request.');
    },
  });

  const v1RemoveConnectionMutation = useMutation({
    mutationFn: async () => {
      if (!profile.connectionId) throw new Error('Connection relationship not found.');
      return removeV1Connection(profile.connectionId, csrfToken);
    },
    onSuccess: () => {
      setActionError(null);
      setActionSuccess(
        connState === 'PENDING_SENT'
          ? `Cancelled request to ${profile.displayName}.`
          : `Removed connection with ${profile.displayName}.`,
      );
      invalidateProfileNetworking();
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to update connection.');
    },
  });

  const v1EndorseMutation = useMutation({
    mutationFn: async () => {
      if (!endorseTarget) throw new Error('Select a skill to endorse.');
      const res = await createV1Endorsement(
        {
          recipientId: profile.userId,
          skillId: endorseTarget.skillId,
          note: endorseNote.trim() || undefined,
        },
        csrfToken,
      );
      if (sessionUser) {
        emitNotification({
          recipientId: profile.userId,
          actorId: sessionUser.id,
          actorName: sessionUser.displayName,
          type: 'endorsement',
          message: `${sessionUser.displayName} endorsed you for ${endorseTarget.name}.`,
        });
      }
      return res;
    },
    onSuccess: (res) => {
      const skillName = res.endorsement.skillName;
      setEndorseTarget(null);
      setEndorseNote('');
      setActionError(null);
      setActionSuccess(`Endorsed ${profile.displayName} for ${skillName}.`);
      invalidateProfileNetworking();
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to submit endorsement.');
    },
  });

  const v1RemoveEndorsementMutation = useMutation({
    mutationFn: async (endorsementId: string) => removeV1Endorsement(endorsementId, csrfToken),
    onSuccess: () => {
      setActionError(null);
      setActionSuccess('Your skill endorsement has been removed.');
      invalidateProfileNetworking();
    },
    onError: (err) => {
      setActionSuccess(null);
      setActionError(err instanceof Error ? err.message : 'Unable to remove endorsement.');
    },
  });

  const connectionActionPending =
    v1ConnectMutation.isPending ||
    v1AcceptMutation.isPending ||
    v1RejectMutation.isPending ||
    v1RemoveConnectionMutation.isPending;

  return (
    <div className="space-y-8">
      {actionSuccess && (
        <SuccessBanner message={actionSuccess} onDismiss={() => setActionSuccess(null)} />
      )}

      {actionError && <ErrorState message={actionError} />}

      {/* Header Identity Card */}
      <Card className="bg-[#111827]/75 border-white/10 flex flex-col lg:flex-row lg:items-start justify-between gap-6">
        <div className="flex flex-col sm:flex-row items-start gap-5 min-w-0">
          <img
            src={profile.avatarUrl || FALLBACK_AVATAR}
            alt={profile.displayName}
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.src = FALLBACK_AVATAR;
            }}
            className="h-24 w-24 sm:h-28 sm:w-28 rounded-2xl object-cover border border-white/15 bg-[#0B1020] shrink-0"
          />
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF] break-words">
                {profile.displayName}
              </h2>
              <span className="font-mono text-xs text-[#A1A1AA]">@{profile.username}</span>
            </div>

            {profile.headline && (
              <p className="text-sm sm:text-base font-medium text-[#FFFFFF]/90">{profile.headline}</p>
            )}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#A1A1AA]">
              {profile.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#4F8CFF]" />
                  {profile.location}
                </span>
              )}
              {profile.openToWork && (
                <>
                  {profile.location && <span aria-hidden="true">·</span>}
                  <span className="text-[#8B5CF6] font-medium">Open to opportunities</span>
                </>
              )}
              {(profile.location || profile.openToWork) && <span aria-hidden="true">·</span>}
              <span className="font-mono tabular-nums text-[#FFFFFF]/80">
                {profile.connections.length}{' '}
                {profile.connections.length === 1 ? 'connection' : 'connections'}
              </span>
              {!isOwnProfile && sessionUser && mutualConnections.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#8B5CF6] font-mono tabular-nums">
                    <Users className="h-3.5 w-3.5" />
                    {mutualConnections.length} mutual
                  </span>
                </>
              )}
            </div>

            {/* Professional External Links */}
            {(ghHref || liHref || webHref) && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                {ghHref && (
                  <a
                    href={ghHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B1020]/85 px-3 py-1.5 font-medium text-[#FFFFFF] hover:border-[#4F8CFF]/50 hover:text-[#4F8CFF] transition-colors"
                  >
                    <Github className="h-3.5 w-3.5" />
                    GitHub
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                )}
                {liHref && (
                  <a
                    href={liHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B1020]/85 px-3 py-1.5 font-medium text-[#FFFFFF] hover:border-[#4F8CFF]/50 hover:text-[#4F8CFF] transition-colors"
                  >
                    <Linkedin className="h-3.5 w-3.5" />
                    LinkedIn
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                )}
                {webHref && (
                  <a
                    href={webHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B1020]/85 px-3 py-1.5 font-medium text-[#FFFFFF] hover:border-[#4F8CFF]/50 hover:text-[#4F8CFF] transition-colors"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Personal Website
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                )}
              </div>
            )}

            {profile.bio && (
              <p className="text-sm text-[#A1A1AA] leading-relaxed max-w-2xl pt-1">
                {profile.bio}
              </p>
            )}

            {profile.interests.length > 0 && (
              <p className="text-xs text-[#A1A1AA] pt-0.5">
                Technical interests:{' '}
                <span className="text-[#FFFFFF]">{profile.interests.join(' · ')}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isOwnProfile ? (
            <>
              <Link to="/profile/edit">
                <Button variant="light" size="sm">
                  Edit Profile
                </Button>
              </Link>
              <Link to="/portfolio">
                <Button variant="secondary" size="sm">
                  Manage Portfolio
                </Button>
              </Link>
            </>
          ) : !sessionUser ? (
            <Link to="/login">
              <Button variant="light" size="sm">
                <UserPlus className="h-3.5 w-3.5" />
                Sign in to Connect
              </Button>
            </Link>
          ) : connState === 'ACCEPTED' ? (
            <>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1020] border border-[#4F8CFF]/40 text-xs font-medium text-[#FFFFFF]">
                <UserCheck className="h-3.5 w-3.5 text-[#4F8CFF]" />
                Connected
              </span>
              {profile.connectionId && (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={v1RemoveConnectionMutation.isPending}
                  disabled={connectionActionPending}
                  onClick={() => v1RemoveConnectionMutation.mutate()}
                >
                  <UserMinus className="h-3.5 w-3.5" />
                  Disconnect
                </Button>
              )}
            </>
          ) : connState === 'PENDING_SENT' ? (
            <>
              <span className="px-3 py-1.5 rounded-lg bg-[#0B1020] border border-white/10 text-xs font-medium text-[#A1A1AA]">
                Request Sent
              </span>
              {profile.connectionId && (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={v1RemoveConnectionMutation.isPending}
                  disabled={connectionActionPending}
                  onClick={() => v1RemoveConnectionMutation.mutate()}
                >
                  Cancel Request
                </Button>
              )}
            </>
          ) : connState === 'PENDING_RECEIVED' ? (
            <>
              <Button
                size="sm"
                variant="light"
                loading={v1AcceptMutation.isPending}
                disabled={connectionActionPending}
                onClick={() => v1AcceptMutation.mutate()}
              >
                <UserCheck className="h-3.5 w-3.5" />
                Accept
              </Button>
              <Button
                size="sm"
                variant="ghost"
                loading={v1RejectMutation.isPending}
                disabled={connectionActionPending}
                onClick={() => v1RejectMutation.mutate()}
              >
                Reject
              </Button>
            </>
          ) : connState === 'DECLINED' ? (
            <>
              <span className="px-3 py-1.5 rounded-lg bg-[#0B1020] border border-white/10 text-xs font-medium text-[#A1A1AA]">
                Request Declined
              </span>
              {profile.connectionId && (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={v1RemoveConnectionMutation.isPending}
                  disabled={connectionActionPending}
                  onClick={() => v1RemoveConnectionMutation.mutate()}
                >
                  Clear
                </Button>
              )}
            </>
          ) : (
            <Button
              size="sm"
              variant="light"
              loading={v1ConnectMutation.isPending}
              disabled={connectionActionPending}
              onClick={() => v1ConnectMutation.mutate()}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Connect
            </Button>
          )}
        </div>
      </Card>

      {/* Own Profile Completion Overview */}
      {isOwnProfile && profile.profileCompletion.score < 100 && (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-[#FFFFFF]">
                Profile Completion
              </h3>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                Missing: {profile.profileCompletion.missingFields.join(' · ')}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-sm font-semibold text-[#4F8CFF] tabular-nums">
                {profile.profileCompletion.score}%
              </span>
              <Link to="/profile/edit">
                <Button size="sm" variant="secondary">
                  Complete Profile
                </Button>
              </Link>
            </div>
          </div>
          <div
            role="progressbar"
            aria-label="Profile completion"
            aria-valuenow={profile.profileCompletion.score}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full rounded-sm bg-[#0B1020] border border-white/10 overflow-hidden"
          >
            <div
              className="h-full bg-gradient-to-r from-[#4F8CFF] to-[#8B5CF6] transition-all duration-300"
              style={{ width: `${profile.profileCompletion.score}%` }}
            />
          </div>
        </Card>
      )}

      {/* Mutual Connections */}
      {!isOwnProfile && sessionUser && mutualConnections.length > 0 && (
        <Card className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-[#FFFFFF] inline-flex items-center gap-2">
              <Users className="h-4 w-4 text-[#8B5CF6]" />
              Mutual Connections ({mutualConnections.length})
            </h3>
            <Link to="/connections" className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors">
              Your Network →
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {mutualConnections.map((m) => (
              <Link
                key={m.userId}
                to={`/developers/${m.username}`}
                className="glass-interactive flex items-center gap-3 p-3 rounded-xl bg-[#0B1020]/85 border border-white/10 hover:border-[#4F8CFF]/40"
              >
                <img
                  src={m.avatarUrl || FALLBACK_AVATAR}
                  alt={m.displayName}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.src = FALLBACK_AVATAR;
                  }}
                  className="h-9 w-9 rounded-lg object-cover border border-white/15 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#FFFFFF] truncate">{m.displayName}</p>
                  <p className="font-mono text-xs text-[#A1A1AA] truncate">@{m.username}</p>
                </div>
              </Link>
            ))}
          </div>
        </Card>
      )}

      {/* Skills & Endorsements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
                Skills & Endorsements
              </h3>
              {!isOwnProfile && sessionUser && !isConnectedPeer && profile.skills.length > 0 && (
                <p className="text-xs text-[#A1A1AA] mt-0.5">
                  Connect with {profile.displayName} to endorse their verified skills.
                </p>
              )}
            </div>
            {isOwnProfile && (
              <Link to="/profile/edit" className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors">
                Manage Skills →
              </Link>
            )}
          </div>

          {profile.skills.length === 0 ? (
            <p className="text-sm text-[#A1A1AA]">No verified skills added yet.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {profile.skills.map((skill) => {
                const viewerEndorsement = sessionUser
                  ? profile.endorsements.find(
                      (e) =>
                        e.endorserId === sessionUser.id &&
                        ((e.skillId && e.skillId === skill.skillId) ||
                          e.skillName.toLowerCase() === skill.name.toLowerCase()),
                    )
                  : undefined;

                return (
                  <div
                    key={skill.id}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-sm font-medium text-[#FFFFFF]">{skill.name}</p>
                      <div className="flex items-center gap-2.5 text-xs text-[#A1A1AA]">
                        <span>{skill.category || 'Engineering'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">Level {skill.proficiency}/5</span>
                        <div
                          aria-hidden="true"
                          className="h-1 w-14 rounded-sm bg-[#0B1020] border border-white/10 overflow-hidden"
                        >
                          <div
                            className="h-full bg-gradient-to-r from-[#4F8CFF] to-[#8B5CF6]"
                            style={{ width: `${Math.min(100, Math.max(0, skill.proficiency * 20))}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="rounded-md border border-white/10 bg-[#0B1020] px-2.5 py-1 font-mono text-xs text-[#FFFFFF] tabular-nums">
                        {skill.endorsementCount}{' '}
                        {skill.endorsementCount === 1 ? 'endorsement' : 'endorsements'}
                      </span>

                      {isConnectedPeer &&
                        (viewerEndorsement ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={v1RemoveEndorsementMutation.isPending}
                            onClick={() =>
                              v1RemoveEndorsementMutation.mutate(viewerEndorsement.id)
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#4F8CFF]" />
                            Endorsed · Remove
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setEndorseTarget({ skillId: skill.skillId, name: skill.name })
                            }
                          >
                            <Award className="h-3.5 w-3.5 text-[#8B5CF6]" />
                            Endorse
                          </Button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
              Peer Endorsements
            </h3>
            <span className="font-mono text-xs text-[#A1A1AA] tabular-nums">
              {profile.endorsements.length}
            </span>
          </div>
          {profile.endorsements.length === 0 ? (
            <p className="text-sm text-[#A1A1AA]">
              Peer endorsements for verified skills will appear here.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {profile.endorsements.slice(0, 8).map((item) => {
                const canRemove = Boolean(sessionUser && item.endorserId === sessionUser.id);
                return (
                  <div key={item.id} className="py-3.5 flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs text-[#A1A1AA]">
                        <Link
                          to={`/developers/${item.endorserUsername}`}
                          className="font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors"
                        >
                          {item.endorserDisplayName}
                        </Link>{' '}
                        endorsed <span className="text-[#4F8CFF] font-medium">{item.skillName}</span>
                      </p>
                      {item.note && <p className="text-xs text-[#A1A1AA] italic">“{item.note}”</p>}
                    </div>

                    {canRemove && (
                      <button
                        type="button"
                        aria-label={`Remove ${item.skillName} endorsement`}
                        disabled={v1RemoveEndorsementMutation.isPending}
                        onClick={() => v1RemoveEndorsementMutation.mutate(item.id)}
                        className="h-9 w-9 sm:h-8 sm:w-8 inline-flex items-center justify-center text-[#A1A1AA] hover:text-red-400 hover:bg-red-950/30 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer shrink-0"
                        title="Remove endorsement"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Featured Projects */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
            {profile.featuredProjects.length > 0 ? 'Featured Projects' : 'Portfolio Projects'}
          </h3>
          <Link to="/portfolio" className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors">
            Open Portfolio →
          </Link>
        </div>
        {showcaseProjects.length === 0 ? (
          <p className="text-sm text-[#A1A1AA]">No featured or public projects yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {showcaseProjects.map((project) => (
              <div
                key={project.id}
                className="glass-interactive group rounded-xl border border-white/10 bg-[#0B1020]/85 overflow-hidden flex flex-col justify-between min-w-0"
              >
                {project.imageUrl && (
                  <div className="overflow-hidden border-b border-white/10">
                    <img
                      src={project.imageUrl}
                      alt={project.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-44 w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  </div>
                )}
                <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        to={`/projects/${project.id}`}
                        className="font-display text-base font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors"
                      >
                        {project.title}
                      </Link>
                      {project.featured && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8B5CF6] shrink-0">
                          <Star className="h-3 w-3 fill-[#8B5CF6]/40" />
                          Featured
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#A1A1AA] leading-relaxed line-clamp-2">{project.summary}</p>
                    {project.techStack.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {project.techStack.slice(0, 6).map((tech) => (
                          <span
                            key={tech}
                            className="rounded-md border border-white/10 bg-[#111827] px-2 py-0.5 font-mono text-[11px] text-[#A1A1AA]"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="pt-3 border-t border-white/10 flex items-center justify-between text-xs">
                    <Link
                      to={`/projects/${project.id}`}
                      className="text-[#4F8CFF] hover:text-[#FFFFFF] font-medium transition-colors"
                    >
                      View Details →
                    </Link>
                    <span className="text-[#A1A1AA] capitalize">
                      {project.status.toLowerCase()}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Published Articles & Connections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
              Published Articles
            </h3>
            <Link to="/blogs" className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors">
              All Blogs →
            </Link>
          </div>
          {profile.publishedArticles.length === 0 ? (
            <p className="text-sm text-[#A1A1AA]">No published technical articles yet.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {profile.publishedArticles.map((article) => (
                <div key={article.id} className="py-3.5 space-y-1.5">
                  <Link
                    to={`/blogs/${article.slug || article.id}`}
                    className="text-sm font-semibold text-[#FFFFFF] hover:text-[#4F8CFF] transition-colors"
                  >
                    {article.title}
                  </Link>
                  <p className="text-xs text-[#A1A1AA] line-clamp-2">{article.excerpt}</p>
                  <p className="text-xs text-[#A1A1AA]/80 font-mono tabular-nums">
                    {article.readingTimeMinutes} min read
                    {article.tags.length > 0 ? ` · ${article.tags.join(' · ')}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">Connections</h3>
            <Link to="/connections" className="text-xs font-medium text-[#4F8CFF] hover:text-[#FFFFFF] transition-colors">
              Network →
            </Link>
          </div>
          {profile.connections.length === 0 ? (
            <p className="text-sm text-[#A1A1AA]">No accepted connections yet.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {profile.connections.slice(0, 6).map((conn) => (
                <Link
                  key={conn.id}
                  to={`/developers/${conn.username}`}
                  className="py-3 flex items-center gap-3 hover:bg-white/[0.04] rounded-lg px-2 transition-colors"
                >
                  <img
                    src={conn.avatarUrl || FALLBACK_AVATAR}
                    alt={conn.displayName}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK_AVATAR;
                    }}
                    className="h-9 w-9 rounded-lg object-cover border border-white/15 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#FFFFFF] truncate">
                      {conn.displayName}
                    </p>
                    <p className="text-xs text-[#A1A1AA] truncate">
                      @{conn.username}
                      {conn.headline ? ` · ${conn.headline}` : ''}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Endorsement Confirmation Dialog */}
      <Dialog
        open={Boolean(endorseTarget)}
        onClose={() => setEndorseTarget(null)}
        title={`Endorse ${endorseTarget?.name || ''}`}
        description={`Confirm your endorsement for ${profile.displayName}'s experience with ${endorseTarget?.name || ''}.`}
      >
        <div className="space-y-4">
          <Input
            label="Optional Context Note"
            placeholder="Collaborated on TypeScript microservices architecture"
            value={endorseNote}
            onChange={(e) => setEndorseNote(e.target.value)}
            maxLength={280}
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={() => setEndorseTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="light"
              loading={v1EndorseMutation.isPending}
              onClick={() => v1EndorseMutation.mutate()}
            >
              Submit Endorsement
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
