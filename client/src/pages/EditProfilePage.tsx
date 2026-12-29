import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FIELD_LIMITS,
  calculateProfileCompletion,
  profileUpdateSchema,
  v1ProfileUpdateSchema,
} from '../../../shared/src/validation.ts';
import { AuthGate } from '../components/ui/AuthGate.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Card } from '../components/ui/Card.tsx';
import { Input, Select, Textarea } from '../components/ui/Input.tsx';
import { ErrorState, SuccessBanner } from '../components/ui/StateViews.tsx';
import {
  addV1Skill,
  fetchV1Profile,
  removeV1Skill,
  updateV1Profile,
  uploadV1Avatar,
} from '../lib/apiClient.ts';
import { getDeveloperProfile, updateDeveloperProfile } from '../lib/firestoreService.ts';
import { queryClient } from '../lib/queryClient.ts';
import { useAuthStore } from '../stores/useAuthStore.ts';

const FALLBACK_AVATAR = '/src/assets/images/avatar_lead_engineer_1798377113809.jpg';

export function EditProfilePage() {
  const { firebaseUser, sessionUser, csrfToken, profile, setProfile, setSessionUser } =
    useAuthStore();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [interestsText, setInterestsText] = useState('');
  const [githubHandle, setGithubHandle] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [openToWork, setOpenToWork] = useState(true);
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');

  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillCategory, setNewSkillCategory] = useState('Engineering');
  const [newSkillProficiency, setNewSkillProficiency] = useState(4);
  const [skillError, setSkillError] = useState<string | null>(null);

  const [avatarUrlPreview, setAvatarUrlPreview] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarSuccess, setAvatarSuccess] = useState<string | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const v1ProfileQuery = useQuery({
    queryKey: ['v1Profile', sessionUser?.id],
    queryFn: () => fetchV1Profile(sessionUser!.id),
    enabled: Boolean(sessionUser?.id),
  });

  const activeSkills = v1ProfileQuery.data?.skills ?? sessionUser?.skills ?? [];

  useEffect(() => {
    const src = v1ProfileQuery.data;
    if (src) {
      setDisplayName(src.displayName);
      setUsername(src.username);
      setHeadline(src.headline || '');
      setBio(src.bio || '');
      setLocation(src.location || '');
      setInterestsText(src.interests.join(', '));
      setGithubHandle(src.githubHandle || '');
      setGithubUrl(src.githubUrl || '');
      setLinkedinUrl(src.linkedinUrl || '');
      setWebsiteUrl(src.websiteUrl || '');
      setOpenToWork(src.openToWork);
      setVisibility(src.visibility === 'PRIVATE' ? 'private' : 'public');
      setAvatarUrlPreview(src.avatarUrl);
      return;
    }
    if (profile) {
      setDisplayName(profile.displayName);
      setUsername(profile.username);
      setHeadline(profile.headline || '');
      setBio(profile.bio || '');
      setLocation(profile.location || '');
      setInterestsText((profile.interests || []).join(', '));
      setGithubHandle(profile.githubHandle || '');
      setGithubUrl(profile.githubUrl || '');
      setLinkedinUrl(profile.linkedinUrl || '');
      setWebsiteUrl(profile.websiteUrl || '');
      setSkillsText(profile.skills.join(', '));
      setOpenToWork(profile.openToWork);
      setVisibility(profile.visibility);
      setAvatarUrlPreview(profile.avatarUrl || null);
      return;
    }
    if (sessionUser) {
      setDisplayName(sessionUser.displayName);
      setUsername(sessionUser.username);
      setHeadline(sessionUser.headline || '');
      setBio(sessionUser.bio || '');
      setLocation(sessionUser.location || '');
      setInterestsText(sessionUser.interests.join(', '));
      setGithubHandle(sessionUser.githubHandle || '');
      setGithubUrl(sessionUser.githubUrl || '');
      setLinkedinUrl(sessionUser.linkedinUrl || '');
      setWebsiteUrl(sessionUser.websiteUrl || '');
      setOpenToWork(sessionUser.openToWork);
      setVisibility(sessionUser.visibility === 'PRIVATE' ? 'private' : 'public');
      setAvatarUrlPreview(sessionUser.avatarUrl);
    }
  }, [v1ProfileQuery.data, profile, sessionUser]);

  const parsedInterests = interestsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, FIELD_LIMITS.interestsMaxCount);

  const liveCompletion = calculateProfileCompletion({
    displayName,
    avatarUrl: avatarUrlPreview,
    headline,
    bio,
    location,
    skillsCount: sessionUser ? activeSkills.length : skillsText.split(',').filter((s) => s.trim()).length,
    interestsCount: parsedInterests.length,
    githubUrl,
    githubHandle,
    linkedinUrl,
    websiteUrl,
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (sessionUser) {
        const parsed = v1ProfileUpdateSchema.safeParse({
          username,
          displayName,
          headline,
          bio,
          location,
          interests: parsedInterests,
          githubHandle,
          githubUrl,
          linkedinUrl,
          websiteUrl,
          openToWork,
          visibility: visibility === 'private' ? 'PRIVATE' : 'PUBLIC',
        });

        if (!parsed.success) {
          const errs: Record<string, string> = {};
          for (const [key, messages] of Object.entries(parsed.error.flatten().fieldErrors)) {
            if (messages && messages[0]) errs[key] = messages[0];
          }
          setFieldErrors(errs);
          throw new Error('Please fix the highlighted fields.');
        }

        setFieldErrors({});
        const updatedProfile = await updateV1Profile(parsed.data, csrfToken);
        setSessionUser({
          ...sessionUser,
          username: updatedProfile.username,
          displayName: updatedProfile.displayName,
          headline: updatedProfile.headline,
          bio: updatedProfile.bio,
          location: updatedProfile.location,
          interests: updatedProfile.interests,
          githubHandle: updatedProfile.githubHandle,
          githubUrl: updatedProfile.githubUrl,
          linkedinUrl: updatedProfile.linkedinUrl,
          websiteUrl: updatedProfile.websiteUrl,
          avatarUrl: updatedProfile.avatarUrl,
          openToWork: updatedProfile.openToWork,
          visibility: updatedProfile.visibility,
          skills: updatedProfile.skills,
          profileCompletion: updatedProfile.profileCompletion,
        });
      }

      if (firebaseUser) {
        const skills = sessionUser
          ? activeSkills.map((s) => s.name)
          : skillsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 15);

        const parsedFs = profileUpdateSchema.safeParse({
          displayName,
          username,
          headline,
          bio,
          location,
          githubHandle,
          githubUrl,
          linkedinUrl,
          websiteUrl,
          interests: parsedInterests,
          skills,
          openToWork,
          visibility,
        });

        if (!parsedFs.success) {
          const errs: Record<string, string> = {};
          for (const [key, messages] of Object.entries(parsedFs.error.flatten().fieldErrors)) {
            if (messages && messages[0]) errs[key] = messages[0];
          }
          setFieldErrors(errs);
          throw new Error('Please fix the highlighted fields.');
        }

        setFieldErrors({});
        await updateDeveloperProfile(firebaseUser.uid, parsedFs.data);
        const updatedFs = await getDeveloperProfile(firebaseUser.uid);
        if (updatedFs) setProfile(updatedFs);
      }

      if (!sessionUser && !firebaseUser) {
        throw new Error('Sign in to save your profile.');
      }
    },
    onSuccess: () => {
      setSaveError(null);
      setSaveSuccess(true);
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
      void queryClient.invalidateQueries({ queryKey: ['v1DeveloperRecommendations'] });
      void queryClient.invalidateQueries({ queryKey: ['developerProfile'] });
      void queryClient.invalidateQueries({ queryKey: ['developers'] });
    },
    onError: (err) => {
      setSaveSuccess(false);
      setSaveError(err instanceof Error ? err.message : 'Failed to save profile.');
    },
  });

  const avatarMutation = useMutation({
    mutationFn: async (file: File) => {
      if (!sessionUser) {
        throw new Error(
          'Cloudinary avatar persistence requires a PostgreSQL session account (/register or /login).',
        );
      }
      if (file.size > FIELD_LIMITS.maxUploadBytes) {
        throw new Error('Avatar file exceeds the 2 MB maximum file size limit.');
      }
      return uploadV1Avatar(file, csrfToken);
    },
    onSuccess: ({ asset, profile: updatedProfile }) => {
      setAvatarError(null);
      setAvatarSuccess('Profile photo uploaded, optimized, and saved.');
      setAvatarUrlPreview(asset.url);
      if (sessionUser) {
        setSessionUser({
          ...sessionUser,
          avatarUrl: updatedProfile.avatarUrl,
          avatarPublicId: updatedProfile.avatarPublicId,
          profileCompletion: updatedProfile.profileCompletion,
        });
      }
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
      void queryClient.invalidateQueries({ queryKey: ['v1DeveloperRecommendations'] });
    },
    onError: (err) => {
      setAvatarSuccess(null);
      setAvatarError(err instanceof Error ? err.message : 'Failed to upload avatar.');
    },
  });

  const addSkillMutation = useMutation({
    mutationFn: async () => {
      if (!sessionUser) {
        throw new Error('PostgreSQL skill management requires signing in with your DevConnect account.');
      }
      return addV1Skill(
        { name: newSkillName, category: newSkillCategory, proficiency: newSkillProficiency },
        csrfToken,
      );
    },
    onSuccess: (updatedSkills) => {
      setSkillError(null);
      setNewSkillName('');
      if (sessionUser) {
        setSessionUser({ ...sessionUser, skills: updatedSkills });
      }
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
      void queryClient.invalidateQueries({ queryKey: ['v1DeveloperRecommendations'] });
    },
    onError: (err) => {
      setSkillError(err instanceof Error ? err.message : 'Failed to add skill.');
    },
  });

  const removeSkillMutation = useMutation({
    mutationFn: async (skillId: string) => removeV1Skill(skillId, csrfToken),
    onSuccess: (updatedSkills) => {
      setSkillError(null);
      if (sessionUser) {
        setSessionUser({ ...sessionUser, skills: updatedSkills });
      }
      void queryClient.invalidateQueries({ queryKey: ['v1Profile'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['v1Developers'] });
      void queryClient.invalidateQueries({ queryKey: ['v1DeveloperRecommendations'] });
    },
    onError: (err) => {
      setSkillError(err instanceof Error ? err.message : 'Failed to remove skill.');
    },
  });

  const handleAvatarFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarError(null);
    setAvatarSuccess(null);
    avatarMutation.mutate(file);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSaveSuccess(false);
    saveMutation.mutate();
  };

  return (
    <AuthGate>
      <div className="max-w-4xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#4F8CFF]">
              Developer Identity
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FFFFFF] mt-1">
              Edit Developer Profile
            </h2>
            <p className="text-sm text-[#A1A1AA] mt-1">
              Customize your public engineering profile, Cloudinary avatar, verified skills, and links.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigate('/profile')}>
            View Public Profile
          </Button>
        </div>

        {/* Profile Completion Meter */}
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-[#FFFFFF]">
                Profile Completion
              </h3>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                {liveCompletion.score === 100
                  ? 'All core developer identity sections are complete.'
                  : `Remaining: ${liveCompletion.missingFields.join(' · ')}`}
              </p>
            </div>
            <span className="font-mono text-lg font-semibold text-[#4F8CFF] tabular-nums">
              {liveCompletion.completedCount}/{liveCompletion.totalCount} ({liveCompletion.score}%)
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Profile completion"
            aria-valuenow={liveCompletion.score}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full rounded-sm bg-[#0B1020] border border-white/10 overflow-hidden"
          >
            <div
              className="h-full bg-gradient-to-r from-[#4F8CFF] to-[#8B5CF6] transition-all duration-300"
              style={{ width: `${liveCompletion.score}%` }}
            />
          </div>
        </Card>

        {/* Avatar Upload Card */}
        <Card className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              <img
                src={avatarUrlPreview || FALLBACK_AVATAR}
                alt={displayName || 'Developer avatar'}
                referrerPolicy="no-referrer"
                decoding="async"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_AVATAR;
                }}
                className="h-20 w-20 rounded-xl object-cover border border-white/15 bg-[#111827] shrink-0"
              />
              <div className="space-y-1 min-w-0">
                <h3 className="font-display text-base font-semibold text-[#FFFFFF]">
                  Profile Picture
                </h3>
                <p className="text-xs text-[#A1A1AA]">
                  PNG, JPEG, WebP, or GIF up to 2 MB. Images are verified and optimized via Cloudinary.
                </p>
              </div>
            </div>

            <label className="btn-cut-border btn-cut-sm min-h-[40px] inline-flex items-center justify-center gap-2 font-medium text-xs px-4 py-2.5 text-[#FFFFFF] focus-within:ring-2 focus-within:ring-[#4F8CFF] cursor-pointer whitespace-nowrap shrink-0">
              <span className="inline-flex items-center gap-2">
                <Upload className="h-3.5 w-3.5" />
                {avatarMutation.isPending ? 'Uploading...' : 'Upload Avatar'}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleAvatarFileChange}
                disabled={avatarMutation.isPending}
                className="sr-only"
              />
            </label>
          </div>
          {avatarError && <ErrorState message={avatarError} />}
          {avatarSuccess && (
            <p role="status" className="text-xs text-emerald-400 inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              {avatarSuccess}
            </p>
          )}
        </Card>

        {/* Core Profile Details & Links */}
        {saveError && <ErrorState message={saveError} />}

        {saveSuccess && (
          <SuccessBanner
            message="Profile saved successfully."
            onDismiss={() => setSaveSuccess(false)}
          />
        )}

        <Card>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <Input
                label="Full Name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                error={fieldErrors['displayName']}
                required
              />
              <Input
                label="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                error={fieldErrors['username']}
                required
              />
            </div>

            <Input
              label="Professional Headline"
              placeholder="Full-Stack Systems Engineer · TypeScript & Distributed APIs"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              error={fieldErrors['headline']}
            />

            <Textarea
              label="Biography"
              rows={4}
              placeholder="Describe the systems you architect, open-source contributions, and engineering philosophy."
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              error={fieldErrors['bio']}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <Input
                label="Location"
                placeholder="Bengaluru / Remote"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                error={fieldErrors['location']}
              />
              <Input
                label="Technical Interests (comma separated)"
                placeholder="Distributed Systems, WebAssembly, PostgreSQL Internals"
                value={interestsText}
                onChange={(e) => setInterestsText(e.target.value)}
                error={fieldErrors['interests']}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <Input
                label="GitHub Username"
                placeholder="octocat"
                value={githubHandle}
                onChange={(e) => setGithubHandle(e.target.value)}
                error={fieldErrors['githubHandle']}
              />
              <Input
                label="GitHub Profile URL"
                placeholder="https://github.com/octocat"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                error={fieldErrors['githubUrl']}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <Input
                label="LinkedIn URL"
                placeholder="https://linkedin.com/in/your-handle"
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
                error={fieldErrors['linkedinUrl']}
              />
              <Input
                label="Personal Website"
                placeholder="https://yourportfolio.dev"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                error={fieldErrors['websiteUrl']}
              />
            </div>

            {!sessionUser && (
              <Input
                label="Skills (comma separated, max 15)"
                placeholder="TypeScript, React, Node.js, PostgreSQL, Prisma"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                error={fieldErrors['skills']}
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 items-center">
              <label className="min-h-[44px] flex items-center gap-3 text-sm text-[#FFFFFF] cursor-pointer">
                <input
                  type="checkbox"
                  checked={openToWork}
                  onChange={(e) => setOpenToWork(e.target.checked)}
                  className="h-4 w-4 rounded border-white/20 bg-[#0B1020] text-[#4F8CFF] focus-visible:ring-2 focus-visible:ring-[#4F8CFF]"
                />
                Open to new engineering opportunities
              </label>

              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-[#FFFFFF]">Profile Visibility</span>
                <div className="flex items-center gap-1.5 p-1 rounded-lg bg-[#0B1020] border border-white/10 w-fit">
                  <button
                    type="button"
                    aria-pressed={visibility === 'public'}
                    onClick={() => setVisibility('public')}
                    className={`min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer ${
                      visibility === 'public'
                        ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                        : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                    }`}
                  >
                    Public
                  </button>
                  <button
                    type="button"
                    aria-pressed={visibility === 'private'}
                    onClick={() => setVisibility('private')}
                    className={`min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer ${
                      visibility === 'private'
                        ? 'bg-[#FFFFFF] text-[#000000] font-semibold'
                        : 'text-[#A1A1AA] hover:text-[#FFFFFF]'
                    }`}
                  >
                    Private
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 flex flex-wrap justify-end gap-3">
              <Button type="button" variant="ghost" onClick={() => navigate('/profile')}>
                Cancel
              </Button>
              <Button type="submit" variant="light" loading={saveMutation.isPending}>
                Save Profile Changes
              </Button>
            </div>
          </form>
        </Card>

        {/* PostgreSQL Skills Add / Remove Manager */}
        {sessionUser && (
          <Card className="space-y-5">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#FFFFFF]">
                Technical Skills ({activeSkills.length}/15)
              </h3>
              <p className="text-xs text-[#A1A1AA] mt-1">
                Add or remove skills displayed on your developer profile.
              </p>
            </div>

            {skillError && <ErrorState message={skillError} />}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5">
                <Input
                  label="Skill Name"
                  placeholder="PostgreSQL"
                  value={newSkillName}
                  onChange={(e) => setNewSkillName(e.target.value)}
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  label="Category"
                  placeholder="Database"
                  value={newSkillCategory}
                  onChange={(e) => setNewSkillCategory(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <Select
                  label="Level"
                  value={newSkillProficiency}
                  onChange={(e) => setNewSkillProficiency(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5].map((lvl) => (
                    <option key={lvl} value={lvl} className="bg-[#111827] text-[#FFFFFF]">
                      {lvl} / 5
                    </option>
                  ))}
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Button
                  type="button"
                  variant="light"
                  className="w-full"
                  disabled={!newSkillName.trim()}
                  loading={addSkillMutation.isPending}
                  onClick={() => addSkillMutation.mutate()}
                >
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              </div>
            </div>

            {activeSkills.length === 0 ? (
              <p className="text-sm text-[#A1A1AA]">No skills added yet.</p>
            ) : (
              <div className="divide-y divide-white/10 pt-2">
                {activeSkills.map((skill) => (
                  <div key={skill.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#FFFFFF] truncate">{skill.name}</p>
                      <p className="text-xs text-[#A1A1AA] font-mono tabular-nums">
                        {skill.category || 'Engineering'} · Proficiency {skill.proficiency}/5 ·{' '}
                        {skill.endorsementCount} endorsements
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${skill.name}`}
                      disabled={removeSkillMutation.isPending}
                      onClick={() => removeSkillMutation.mutate(skill.id)}
                      className="h-10 w-10 sm:h-9 sm:w-9 shrink-0 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-red-300 hover:bg-red-950/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>
    </AuthGate>
  );
}
