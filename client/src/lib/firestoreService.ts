import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  BlogStatus,
  ConnectionRecord,
  ConnectionStatus,
  DeveloperProfile,
  EndorsementRecord,
  NotificationRecord,
  NotificationType,
  PortfolioProject,
  ProfileVisibility,
  TechnicalBlog,
  UserSettings,
} from '../../../shared/src/types.ts';
import { estimateReadingTimeMinutes, slugifyTitle } from '../../../shared/src/validation.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';

function toIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function sanitizeUsername(raw: string, uid: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  const suffix = uid.slice(0, 6).toLowerCase().replace(/[^a-z0-9]/g, 'x');
  return cleaned.length >= 2 ? `${cleaned}-${suffix}` : `dev-${suffix}`;
}

export async function ensureDeveloperBootstrap(user: User): Promise<DeveloperProfile> {
  const devPath = `developers/${user.uid}`;
  const settingsPath = `userSettings/${user.uid}`;

  try {
    const devRef = doc(db, 'developers', user.uid);
    const devSnap = await getDoc(devRef);

    if (!devSnap.exists()) {
      const baseName = user.displayName || user.email?.split('@')[0] || 'Developer';
      const username = sanitizeUsername(baseName, user.uid);
      await setDoc(devRef, {
        uid: user.uid,
        username,
        displayName: baseName.slice(0, 80),
        headline: 'Software Engineer',
        bio: '',
        location: '',
        githubHandle: '',
        websiteUrl: '',
        avatarUrl: user.photoURL || '',
        skills: ['TypeScript', 'React'],
        openToWork: true,
        visibility: 'public',
        endorsementCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const settingsRef = doc(db, 'userSettings', user.uid);
    const settingsSnap = await getDoc(settingsRef);
    if (!settingsSnap.exists()) {
      await setDoc(settingsRef, {
        uid: user.uid,
        email: user.email || 'unknown@example.com',
        emailNotifications: true,
        connectionAlerts: true,
        endorsementAlerts: true,
        githubConnected: false,
        githubUsername: '',
        updatedAt: serverTimestamp(),
      });
    }

    const fresh = await getDoc(devRef);
    const d = fresh.data()!;
    return {
      id: fresh.id,
      uid: d.uid,
      username: d.username,
      displayName: d.displayName,
      headline: d.headline ?? '',
      bio: d.bio ?? '',
      location: d.location ?? '',
      githubHandle: d.githubHandle ?? '',
      websiteUrl: d.websiteUrl ?? '',
      avatarUrl: d.avatarUrl ?? '',
      skills: Array.isArray(d.skills) ? d.skills : [],
      openToWork: Boolean(d.openToWork),
      visibility: d.visibility as ProfileVisibility,
      endorsementCount: Number(d.endorsementCount ?? 0),
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  } catch (error) {
    return handleFirestoreError(error, OperationType.WRITE, devPath || settingsPath);
  }
}

export async function getDeveloperProfile(uid: string): Promise<DeveloperProfile | null> {
  const path = `developers/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'developers', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: snap.id,
      uid: d.uid,
      username: d.username,
      displayName: d.displayName,
      headline: d.headline ?? '',
      bio: d.bio ?? '',
      location: d.location ?? '',
      githubHandle: d.githubHandle ?? '',
      websiteUrl: d.websiteUrl ?? '',
      avatarUrl: d.avatarUrl ?? '',
      skills: Array.isArray(d.skills) ? d.skills : [],
      openToWork: Boolean(d.openToWork),
      visibility: d.visibility as ProfileVisibility,
      endorsementCount: Number(d.endorsementCount ?? 0),
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  } catch (error) {
    return handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateDeveloperProfile(
  uid: string,
  input: {
    username: string;
    displayName: string;
    headline: string;
    bio: string;
    location: string;
    githubHandle: string;
    websiteUrl: string;
    skills: string[];
    openToWork: boolean;
    visibility: ProfileVisibility;
  },
): Promise<void> {
  const path = `developers/${uid}`;
  try {
    await updateDoc(doc(db, 'developers', uid), {
      username: input.username.trim(),
      displayName: input.displayName.trim(),
      headline: input.headline.trim(),
      bio: input.bio.trim(),
      location: input.location.trim(),
      githubHandle: input.githubHandle.trim(),
      websiteUrl: input.websiteUrl.trim(),
      skills: input.skills.slice(0, 15),
      openToWork: input.openToWork,
      visibility: input.visibility,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listPublicDevelopers(): Promise<DeveloperProfile[]> {
  const path = 'developers';
  try {
    const q = query(collection(db, path), where('visibility', '==', 'public'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        uid: d.uid,
        username: d.username,
        displayName: d.displayName,
        headline: d.headline ?? '',
        bio: d.bio ?? '',
        location: d.location ?? '',
        githubHandle: d.githubHandle ?? '',
        websiteUrl: d.websiteUrl ?? '',
        avatarUrl: d.avatarUrl ?? '',
        skills: Array.isArray(d.skills) ? d.skills : [],
        openToWork: Boolean(d.openToWork),
        visibility: d.visibility as ProfileVisibility,
        endorsementCount: Number(d.endorsementCount ?? 0),
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    });
  } catch (error) {
    return handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getUserSettings(uid: string): Promise<UserSettings | null> {
  const path = `userSettings/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'userSettings', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: d.uid,
      email: d.email,
      emailNotifications: Boolean(d.emailNotifications),
      connectionAlerts: Boolean(d.connectionAlerts),
      endorsementAlerts: Boolean(d.endorsementAlerts),
      githubConnected: Boolean(d.githubConnected),
      githubUsername: d.githubUsername ?? '',
      updatedAt: toIso(d.updatedAt),
    };
  } catch (error) {
    return handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateUserSettings(
  uid: string,
  patch: Partial<
    Pick<
      UserSettings,
      'emailNotifications' | 'connectionAlerts' | 'endorsementAlerts' | 'githubConnected' | 'githubUsername'
    >
  >,
): Promise<void> {
  const path = `userSettings/${uid}`;
  try {
    await updateDoc(doc(db, 'userSettings', uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listProjects(currentUid?: string): Promise<PortfolioProject[]> {
  const path = 'projects';
  try {
    const map = new Map<string, PortfolioProject>();
    const mapDoc = (docSnap: { id: string; data: () => Record<string, unknown> }): PortfolioProject => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        ownerId: String(d.ownerId),
        ownerName: String(d.ownerName),
        title: String(d.title),
        summary: String(d.summary),
        repositoryUrl: typeof d.repositoryUrl === 'string' ? d.repositoryUrl : '',
        liveUrl: typeof d.liveUrl === 'string' ? d.liveUrl : '',
        techStack: Array.isArray(d.techStack) ? (d.techStack as string[]) : [],
        visibility: d.visibility as ProfileVisibility,
        featured: Boolean(d.featured),
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    };

    const publicSnap = await getDocs(
      query(collection(db, path), where('visibility', '==', 'public'), limit(50)),
    );
    for (const s of publicSnap.docs) {
      map.set(s.id, mapDoc(s));
    }

    if (currentUid) {
      const ownSnap = await getDocs(
        query(collection(db, path), where('ownerId', '==', currentUid), limit(50)),
      );
      for (const s of ownSnap.docs) {
        map.set(s.id, mapDoc(s));
      }
    }

    return Array.from(map.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    return handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createProject(
  ownerId: string,
  ownerName: string,
  input: {
    title: string;
    summary: string;
    repositoryUrl: string;
    liveUrl: string;
    techStack: string[];
    visibility: ProfileVisibility;
    featured: boolean;
  },
): Promise<string> {
  const path = 'projects';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId,
      ownerName: ownerName.slice(0, 80),
      title: input.title.trim(),
      summary: input.summary.trim(),
      repositoryUrl: input.repositoryUrl.trim(),
      liveUrl: input.liveUrl.trim(),
      techStack: input.techStack.slice(0, 12),
      visibility: input.visibility,
      featured: input.featured,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    return handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProject(
  projectId: string,
  input: {
    title: string;
    summary: string;
    repositoryUrl: string;
    liveUrl: string;
    techStack: string[];
    visibility: ProfileVisibility;
    featured: boolean;
  },
): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await updateDoc(doc(db, 'projects', projectId), {
      title: input.title.trim(),
      summary: input.summary.trim(),
      repositoryUrl: input.repositoryUrl.trim(),
      liveUrl: input.liveUrl.trim(),
      techStack: input.techStack.slice(0, 12),
      visibility: input.visibility,
      featured: input.featured,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProject(projectId: string): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listBlogs(currentUid?: string): Promise<TechnicalBlog[]> {
  const path = 'blogs';
  try {
    const map = new Map<string, TechnicalBlog>();
    const mapDoc = (docSnap: { id: string; data: () => Record<string, unknown> }): TechnicalBlog => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        authorId: String(d.authorId),
        authorName: String(d.authorName),
        authorUsername: String(d.authorUsername),
        title: String(d.title),
        slug: String(d.slug),
        excerpt: String(d.excerpt),
        content: String(d.content),
        tags: Array.isArray(d.tags) ? (d.tags as string[]) : [],
        readingTimeMinutes: Number(d.readingTimeMinutes ?? 1),
        status: d.status as BlogStatus,
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    };

    const pubSnap = await getDocs(
      query(collection(db, path), where('status', '==', 'published'), limit(50)),
    );
    for (const s of pubSnap.docs) {
      map.set(s.id, mapDoc(s));
    }

    if (currentUid) {
      const ownSnap = await getDocs(
        query(collection(db, path), where('authorId', '==', currentUid), limit(50)),
      );
      for (const s of ownSnap.docs) {
        map.set(s.id, mapDoc(s));
      }
    }

    return Array.from(map.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    return handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getBlogById(blogId: string): Promise<TechnicalBlog | null> {
  const path = `blogs/${blogId}`;
  try {
    const snap = await getDoc(doc(db, 'blogs', blogId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: snap.id,
      authorId: d.authorId,
      authorName: d.authorName,
      authorUsername: d.authorUsername,
      title: d.title,
      slug: d.slug,
      excerpt: d.excerpt,
      content: d.content,
      tags: Array.isArray(d.tags) ? d.tags : [],
      readingTimeMinutes: Number(d.readingTimeMinutes ?? 1),
      status: d.status as BlogStatus,
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  } catch (error) {
    return handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveBlog(
  author: DeveloperProfile,
  input: {
    id?: string;
    title: string;
    excerpt: string;
    content: string;
    tags: string[];
    status: BlogStatus;
  },
): Promise<string> {
  const slug = slugifyTitle(input.title);
  const readingTimeMinutes = estimateReadingTimeMinutes(input.content);

  if (input.id) {
    const path = `blogs/${input.id}`;
    try {
      await updateDoc(doc(db, 'blogs', input.id), {
        authorName: author.displayName,
        authorUsername: author.username,
        title: input.title.trim(),
        slug,
        excerpt: input.excerpt.trim(),
        content: input.content.trim(),
        tags: input.tags.slice(0, 8),
        readingTimeMinutes,
        status: input.status,
        updatedAt: serverTimestamp(),
      });
      return input.id;
    } catch (error) {
      return handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  const path = 'blogs';
  try {
    const ref = await addDoc(collection(db, path), {
      authorId: author.uid,
      authorName: author.displayName,
      authorUsername: author.username,
      title: input.title.trim(),
      slug,
      excerpt: input.excerpt.trim(),
      content: input.content.trim(),
      tags: input.tags.slice(0, 8),
      readingTimeMinutes,
      status: input.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    return handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteBlog(blogId: string): Promise<void> {
  const path = `blogs/${blogId}`;
  try {
    await deleteDoc(doc(db, 'blogs', blogId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listConnections(uid: string): Promise<ConnectionRecord[]> {
  const path = 'connections';
  try {
    const q = query(
      collection(db, path),
      where('participants', 'array-contains', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        requesterId: d.requesterId,
        requesterName: d.requesterName,
        recipientId: d.recipientId,
        recipientName: d.recipientName,
        participants: d.participants as [string, string],
        status: d.status as ConnectionStatus,
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    });
  } catch (error) {
    return handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function sendConnectionRequest(
  requester: DeveloperProfile,
  recipient: DeveloperProfile,
): Promise<string> {
  const pairId = [requester.uid, recipient.uid].sort().join('_');
  const path = `connections/${pairId}`;
  try {
    await setDoc(doc(db, 'connections', pairId), {
      requesterId: requester.uid,
      requesterName: requester.displayName,
      recipientId: recipient.uid,
      recipientName: recipient.displayName,
      participants: [requester.uid, recipient.uid],
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await createNotification({
      recipientId: recipient.uid,
      actorId: requester.uid,
      actorName: requester.displayName,
      type: 'connection_request',
      message: `${requester.displayName} sent you a connection request.`,
    });

    return pairId;
  } catch (error) {
    return handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function respondToConnection(
  connection: ConnectionRecord,
  actor: DeveloperProfile,
  status: 'accepted' | 'declined',
): Promise<void> {
  const path = `connections/${connection.id}`;
  try {
    await updateDoc(doc(db, 'connections', connection.id), {
      status,
      updatedAt: serverTimestamp(),
    });

    if (status === 'accepted') {
      await createNotification({
        recipientId: connection.requesterId,
        actorId: actor.uid,
        actorName: actor.displayName,
        type: 'connection_accepted',
        message: `${actor.displayName} accepted your connection request.`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeConnection(connectionId: string): Promise<void> {
  const path = `connections/${connectionId}`;
  try {
    await deleteDoc(doc(db, 'connections', connectionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listEndorsements(recipientId: string): Promise<EndorsementRecord[]> {
  const path = 'endorsements';
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      where('recipientId', '==', recipientId),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        endorserId: d.endorserId,
        endorserName: d.endorserName,
        recipientId: d.recipientId,
        skill: d.skill,
        note: d.note ?? '',
        visibility: 'public',
        createdAt: toIso(d.createdAt),
      };
    });
  } catch (error) {
    return handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function endorseDeveloperSkill(
  endorser: DeveloperProfile,
  recipientId: string,
  skill: string,
  note = '',
): Promise<string> {
  const path = 'endorsements';
  try {
    const ref = await addDoc(collection(db, path), {
      endorserId: endorser.uid,
      endorserName: endorser.displayName,
      recipientId,
      skill: skill.trim().slice(0, 50),
      note: note.trim().slice(0, 280),
      visibility: 'public',
      createdAt: serverTimestamp(),
    });

    await createNotification({
      recipientId,
      actorId: endorser.uid,
      actorName: endorser.displayName,
      type: 'endorsement',
      message: `${endorser.displayName} endorsed you for ${skill.trim()}.`,
    });

    return ref.id;
  } catch (error) {
    return handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createNotification(input: {
  recipientId: string;
  actorId: string;
  actorName: string;
  type: NotificationType;
  message: string;
}): Promise<string> {
  const path = 'notifications';
  try {
    const ref = await addDoc(collection(db, path), {
      recipientId: input.recipientId,
      actorId: input.actorId,
      actorName: input.actorName.slice(0, 80),
      type: input.type,
      message: input.message.slice(0, 280),
      read: false,
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    return handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToNotifications(
  uid: string,
  onData: (items: NotificationRecord[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'notifications';
  const q = query(collection(db, path), where('recipientId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: NotificationRecord[] = snapshot.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            recipientId: d.recipientId,
            actorId: d.actorId,
            actorName: d.actorName,
            type: d.type as NotificationType,
            message: d.message,
            read: Boolean(d.read),
            createdAt: toIso(d.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
