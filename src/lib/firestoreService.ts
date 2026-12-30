import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, SUPER_ADMIN_EMAIL } from './firebase';
import type {
  Announcement,
  AuditLog,
  Candidate,
  DebateEvent,
  Election,
  LoginHistoryItem,
  NotificationItem,
  Organization,
  Position,
  SystemSettings,
  UserPrivateInfo,
  UserProfile,
  UserRole,
  VoteReceipt,
  VoterRecord,
} from '../types/election';

export function makeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function generateVoterNumber(): string {
  const yr = new Date().getFullYear();
  const num = Math.floor(100000 + Math.random() * 900000);
  return `VTR-${yr}-${num}`;
}

export function detectDeviceString(): { browser: string; os: string; deviceType: string; summary: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua) && !/Chrome\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS X/.test(ua)
      ? 'macOS'
      : /Android/.test(ua)
        ? 'Android'
        : /iPhone|iPad|iPod/.test(ua)
          ? 'iOS'
          : 'Linux';
  const deviceType = /Mobile|Android|iPhone/.test(ua) ? 'Mobile' : /iPad|Tablet/.test(ua) ? 'Tablet' : 'Desktop';
  return { browser, os, deviceType, summary: `${browser} on ${os} (${deviceType})` };
}

export async function ensureUserProfile(firebaseUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}): Promise<{ profile: UserProfile; privateInfo: UserPrivateInfo }> {
  const userRef = doc(db, 'users', firebaseUser.uid);
  const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'pii');
  const isDefaultSuperAdmin =
    firebaseUser.email === SUPER_ADMIN_EMAIL && firebaseUser.emailVerified;

  try {
    const existingSnap = await getDoc(userRef);
    const now = new Date().toISOString();
    let profile: UserProfile;

    if (!existingSnap.exists()) {
      const role: UserRole = isDefaultSuperAdmin ? 'super_admin' : 'voter';
      profile = {
        id: firebaseUser.uid,
        uid: firebaseUser.uid,
        displayName: (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Civic Member').slice(0, 120),
        role,
        status: 'active',
        avatarUrl: firebaseUser.photoURL || '/src/assets/images/candidate_portrait_2_1796859491165.jpg',
        voterNumber: generateVoterNumber(),
        createdAt: now,
        updatedAt: now,
      };
      const { id: _ignoreId, ...profilePayload } = profile;
      await setDoc(userRef, profilePayload);

      if (isDefaultSuperAdmin) {
        await setDoc(doc(db, 'admins', firebaseUser.uid), { uid: firebaseUser.uid, grantedAt: now });
      }
    } else {
      const data = existingSnap.data() as Omit<UserProfile, 'id'>;
      profile = { id: existingSnap.id, ...data };
      if (isDefaultSuperAdmin && profile.role !== 'super_admin') {
        await updateDoc(userRef, { role: 'super_admin', updatedAt: now });
        await setDoc(doc(db, 'admins', firebaseUser.uid), { uid: firebaseUser.uid, grantedAt: now });
        profile.role = 'super_admin';
      }
    }

    const privSnap = await getDoc(privateRef);
    let privateInfo: UserPrivateInfo;
    if (!privSnap.exists()) {
      privateInfo = {
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        emailVerified: firebaseUser.emailVerified,
        twoFactorEnabled: false,
        rememberMe: true,
        sessionTimeoutMinutes: 30,
        updatedAt: now,
      };
      await setDoc(privateRef, privateInfo);
    } else {
      privateInfo = privSnap.data() as UserPrivateInfo;
      if (privateInfo.emailVerified !== firebaseUser.emailVerified) {
        await updateDoc(privateRef, { emailVerified: firebaseUser.emailVerified, updatedAt: now });
        privateInfo.emailVerified = firebaseUser.emailVerified;
      }
    }

    // Automatically register every non-super-admin account into the Voter Registry as pending approval
    // so administrators can immediately review and approve registered voters.
    if (profile.role === 'voter') {
      try {
        const autoVoterRef = doc(db, 'voters', `vtr_user_${firebaseUser.uid}`);
        const autoVoterSnap = await getDoc(autoVoterRef);
        if (!autoVoterSnap.exists()) {
          const vNum = profile.voterNumber || generateVoterNumber();
          await setDoc(autoVoterRef, {
            userId: firebaseUser.uid,
            organizationId: profile.organizationId || 'pending_assignment',
            electionId: 'pending_assignment',
            voterNumber: vNum,
            fullName: profile.displayName.length >= 2 ? profile.displayName : 'Registered Voter',
            approvalStatus: 'pending',
            qrToken: `CBQR-${vNum}-${firebaseUser.uid.slice(0, 6).toUpperCase()}`,
            registeredAt: now,
          });
        }
      } catch {
        // Non-blocking if voter record already created via another path
      }
    }

    return { profile, privateInfo };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
  }
}

export async function recordLoginHistory(userId: string, email: string, method: string, status: 'success' | 'failed') {
  const dev = detectDeviceString();
  const entryId = makeId('login');
  try {
    await setDoc(doc(db, 'loginHistory', entryId), {
      userId,
      email,
      method,
      browser: dev.browser,
      os: dev.os,
      deviceType: dev.deviceType,
      status,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-blocking audit telemetry
  }
}

export async function logAuditAction(action: string, targetType: string, targetId: string, details: string) {
  const user = auth.currentUser;
  if (!user) return;
  const dev = detectDeviceString();
  const logId = makeId('audit');
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: action.slice(0, 120),
      targetType: targetType.slice(0, 80),
      targetId: targetId.slice(0, 128),
      details: details.slice(0, 1000),
      deviceInfo: dev.summary.slice(0, 300),
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${logId}`);
  }
}

export async function createNotification(
  recipientUid: string,
  type: string,
  title: string,
  message: string,
  channel = 'in_app',
) {
  const id = makeId('notif');
  try {
    await setDoc(doc(db, 'notifications', id), {
      recipientUid,
      type,
      title: title.slice(0, 160),
      message: message.slice(0, 500),
      read: false,
      channel,
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

// --- Read Operations ---
export async function fetchOrganizations(): Promise<Organization[]> {
  try {
    const snap = await getDocs(query(collection(db, 'organizations'), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Organization, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'organizations');
  }
}

export async function fetchElections(): Promise<Election[]> {
  try {
    const snap = await getDocs(query(collection(db, 'elections'), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Election, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'elections');
  }
}

export function subscribeToElections(onData: (items: Election[]) => void): Unsubscribe {
  const q = query(collection(db, 'elections'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Election, 'id'>) })));
    },
    (error) => {
      if (auth.currentUser) {
        handleFirestoreError(error, OperationType.LIST, 'elections');
      }
    },
  );
}

export function subscribeToElectionDetails(
  electionId: string,
  onPositions: (positions: Position[]) => void,
  onCandidates: (candidates: Candidate[]) => void,
): () => void {
  const posQ = query(collection(db, 'elections', electionId, 'positions'), orderBy('sortOrder', 'asc'), limit(50));
  const candQ = query(collection(db, 'elections', electionId, 'candidates'), orderBy('ballotNumber', 'asc'), limit(100));

  const unsubPos = onSnapshot(
    posQ,
    (snap) => onPositions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Position, 'id'>) }))),
    (err) => {
      if (auth.currentUser) {
        handleFirestoreError(err, OperationType.LIST, `elections/${electionId}/positions`);
      }
    },
  );

  const unsubCand = onSnapshot(
    candQ,
    (snap) => onCandidates(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Candidate, 'id'>) }))),
    (err) => {
      if (auth.currentUser) {
        handleFirestoreError(err, OperationType.LIST, `elections/${electionId}/candidates`);
      }
    },
  );

  return () => {
    unsubPos();
    unsubCand();
  };
}

export async function fetchElectionPositionsAndCandidates(electionId: string) {
  try {
    const [posSnap, candSnap] = await Promise.all([
      getDocs(query(collection(db, 'elections', electionId, 'positions'), orderBy('sortOrder', 'asc'), limit(50))),
      getDocs(query(collection(db, 'elections', electionId, 'candidates'), orderBy('ballotNumber', 'asc'), limit(100))),
    ]);
    return {
      positions: posSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Position, 'id'>) })),
      candidates: candSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Candidate, 'id'>) })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `elections/${electionId}`);
  }
}

export async function fetchUsers(isStaff: boolean, uid: string): Promise<UserProfile[]> {
  try {
    const q = isStaff
      ? query(collection(db, 'users'), limit(100))
      : query(collection(db, 'users'), where('uid', '==', uid), limit(1));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function fetchVoters(isStaff: boolean, uid: string): Promise<VoterRecord[]> {
  try {
    const q = isStaff
      ? query(collection(db, 'voters'), limit(150))
      : query(collection(db, 'voters'), where('userId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VoterRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'voters');
  }
}

export async function fetchDebates(): Promise<DebateEvent[]> {
  try {
    const snap = await getDocs(query(collection(db, 'debates'), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DebateEvent, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'debates');
  }
}

export async function fetchAnnouncements(): Promise<Announcement[]> {
  try {
    const snap = await getDocs(query(collection(db, 'announcements'), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'announcements');
  }
}

export async function fetchNotifications(isStaff: boolean, uid: string): Promise<NotificationItem[]> {
  try {
    if (isStaff) {
      const snap = await getDocs(query(collection(db, 'notifications'), limit(60)));
      return snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }
    const [personalSnap, broadcastSnap] = await Promise.all([
      getDocs(query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(30))),
      getDocs(query(collection(db, 'notifications'), where('recipientUid', '==', 'all'), limit(30))),
    ]);
    const map = new Map<string, NotificationItem>();
    [...personalSnap.docs, ...broadcastSnap.docs].forEach((d) => {
      map.set(d.id, { id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) });
    });
    return Array.from(map.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'notifications');
  }
}

export async function fetchAuditLogs(isStaff: boolean): Promise<AuditLog[]> {
  if (!isStaff) return [];
  try {
    const snap = await getDocs(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'auditLogs');
  }
}

export async function fetchLoginHistory(isStaff: boolean, uid: string): Promise<LoginHistoryItem[]> {
  try {
    const q = isStaff
      ? query(collection(db, 'loginHistory'), limit(60))
      : query(collection(db, 'loginHistory'), where('userId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LoginHistoryItem, 'id'>) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'loginHistory');
  }
}

export async function fetchSystemSettings(): Promise<SystemSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'global'));
    if (snap.exists()) return snap.data() as SystemSettings;
    return {
      siteName: 'CivicBallot',
      tagline: 'Transparent Multi-Organization Election Governance',
      maintenanceMode: false,
      accentTheme: 'cobalt',
      sessionTimeoutMinutes: 30,
      defaultLanguage: 'en',
      allowRegistration: true,
      enableEmailNotifications: true,
    };
  } catch {
    return {
      siteName: 'CivicBallot',
      tagline: 'Transparent Multi-Organization Election Governance',
      maintenanceMode: false,
      accentTheme: 'cobalt',
      sessionTimeoutMinutes: 30,
      defaultLanguage: 'en',
      allowRegistration: true,
      enableEmailNotifications: true,
    };
  }
}

export async function hasVotedInElection(electionId: string, uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'ballotLocks', `${electionId}_${uid}`));
    return snap.exists();
  } catch {
    return false;
  }
}

// --- Write / Mutation Operations ---
export async function saveOrganization(org: Partial<Organization> & { id?: string }) {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required');
  const id = org.id || makeId('org');
  const now = new Date().toISOString();
  try {
    if (org.id) {
      await updateDoc(doc(db, 'organizations', id), {
        name: org.name,
        type: org.type,
        description: org.description || '',
        address: org.address || '',
        contactEmail: org.contactEmail || '',
        logoUrl: org.logoUrl || '',
        status: org.status || 'active',
        updatedAt: now,
      });
      await logAuditAction('Updated Organization', 'organization', id, `Updated ${org.name}`);
    } else {
      await setDoc(doc(db, 'organizations', id), {
        name: org.name || 'New Organization',
        type: org.type || 'Association',
        description: org.description || '',
        address: org.address || '',
        contactEmail: org.contactEmail || '',
        logoUrl: org.logoUrl || '',
        status: org.status || 'active',
        createdBy: user.uid,
        createdAt: now,
        updatedAt: now,
      });
      await logAuditAction('Created Organization', 'organization', id, `Created ${org.name}`);
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `organizations/${id}`);
  }
}

export async function removeOrganization(orgId: string) {
  try {
    await deleteDoc(doc(db, 'organizations', orgId));
    await logAuditAction('Deleted Organization', 'organization', orgId, 'Removed organization record');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `organizations/${orgId}`);
  }
}

export async function saveElection(el: Partial<Election> & { id?: string }) {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required');
  const id = el.id || makeId('elec');
  const now = new Date().toISOString();
  try {
    if (el.id) {
      await updateDoc(doc(db, 'elections', id), {
        organizationId: el.organizationId,
        title: el.title,
        description: el.description || '',
        bannerUrl: el.bannerUrl || '/src/assets/images/election_hero_banner_1796859490608.jpg',
        status: el.status || 'draft',
        startAt: el.startAt,
        endAt: el.endAt,
        allowQrVoting: el.allowQrVoting ?? true,
        requireFaceVerification: el.requireFaceVerification ?? false,
        updatedAt: now,
      });
      await logAuditAction('Updated Election', 'election', id, `Status: ${el.status} · ${el.title}`);
    } else {
      await setDoc(doc(db, 'elections', id), {
        organizationId: el.organizationId || 'org_default',
        title: el.title || 'Untitled Election',
        description: el.description || '',
        bannerUrl: el.bannerUrl || '/src/assets/images/election_hero_banner_1796859490608.jpg',
        status: el.status || 'draft',
        startAt: el.startAt || now,
        endAt: el.endAt || new Date(Date.now() + 86400000 * 3).toISOString(),
        allowQrVoting: el.allowQrVoting ?? true,
        requireFaceVerification: el.requireFaceVerification ?? false,
        totalBallotsCast: 0,
        invalidBallots: 0,
        createdBy: user.uid,
        createdAt: now,
        updatedAt: now,
      });
      await logAuditAction('Created Election', 'election', id, `Created ${el.title}`);
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `elections/${id}`);
  }
}

export async function duplicateElection(source: Election) {
  const { positions } = await fetchElectionPositionsAndCandidates(source.id);
  const newId = await saveElection({
    organizationId: source.organizationId,
    title: `${source.title} (Copy)`,
    description: source.description,
    bannerUrl: source.bannerUrl,
    status: 'draft',
    startAt: new Date(Date.now() + 86400000).toISOString(),
    endAt: new Date(Date.now() + 86400000 * 4).toISOString(),
    allowQrVoting: source.allowQrVoting,
    requireFaceVerification: source.requireFaceVerification,
  });
  for (const p of positions) {
    await savePosition({
      electionId: newId,
      title: p.title,
      description: p.description,
      maxWinners: p.maxWinners,
      sortOrder: p.sortOrder,
    });
  }
  await logAuditAction('Duplicated Election', 'election', newId, `Duplicated from ${source.id}`);
  return newId;
}

export async function removeElection(electionId: string) {
  try {
    await deleteDoc(doc(db, 'elections', electionId));
    await logAuditAction('Deleted Election', 'election', electionId, 'Deleted election');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `elections/${electionId}`);
  }
}

export async function savePosition(pos: Partial<Position> & { electionId: string; id?: string }) {
  const id = pos.id || makeId('pos');
  const path = `elections/${pos.electionId}/positions/${id}`;
  try {
    await setDoc(
      doc(db, 'elections', pos.electionId, 'positions', id),
      {
        electionId: pos.electionId,
        title: pos.title || 'Position',
        description: pos.description || '',
        maxWinners: pos.maxWinners || 1,
        sortOrder: pos.sortOrder ?? 1,
        createdAt: pos.createdAt || new Date().toISOString(),
      },
      { merge: true },
    );
    await logAuditAction(pos.id ? 'Updated Position' : 'Added Position', 'position', id, pos.title || '');
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removePosition(electionId: string, positionId: string) {
  try {
    await deleteDoc(doc(db, 'elections', electionId, 'positions', positionId));
    await logAuditAction('Deleted Position', 'position', positionId, `Removed from ${electionId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `elections/${electionId}/positions/${positionId}`);
  }
}

export async function saveCandidate(cand: Partial<Candidate> & { electionId: string; positionId: string; id?: string }) {
  const id = cand.id || makeId('cand');
  const path = `elections/${cand.electionId}/candidates/${id}`;
  try {
    if (cand.id) {
      await updateDoc(doc(db, 'elections', cand.electionId, 'candidates', id), {
        positionId: cand.positionId,
        organizationId: cand.organizationId || '',
        name: cand.name,
        party: cand.party || 'Independent',
        ballotNumber: cand.ballotNumber || 1,
        photoUrl: cand.photoUrl || '/src/assets/images/candidate_portrait_1_1796859490791.jpg',
        posterUrl: cand.posterUrl || '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
        biography: cand.biography || '',
        platform: cand.platform || '',
        status: cand.status || 'approved',
      });
    } else {
      await setDoc(doc(db, 'elections', cand.electionId, 'candidates', id), {
        electionId: cand.electionId,
        positionId: cand.positionId,
        organizationId: cand.organizationId || '',
        name: cand.name || 'Candidate',
        party: cand.party || 'Independent',
        ballotNumber: cand.ballotNumber || 1,
        photoUrl: cand.photoUrl || '/src/assets/images/candidate_portrait_1_1796859490791.jpg',
        posterUrl: cand.posterUrl || '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
        biography: cand.biography || '',
        platform: cand.platform || '',
        status: cand.status || 'approved',
        voteCount: 0,
        createdAt: new Date().toISOString(),
      });
      await createNotification('all', 'new_candidate', 'New Candidate Filed', `${cand.name} was added to the official slate.`);
    }
    await logAuditAction(cand.id ? 'Updated Candidate' : 'Added Candidate', 'candidate', id, cand.name || '');
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeCandidate(electionId: string, candidateId: string) {
  try {
    await deleteDoc(doc(db, 'elections', electionId, 'candidates', candidateId));
    await logAuditAction('Deleted Candidate', 'candidate', candidateId, `Removed from ${electionId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `elections/${electionId}/candidates/${candidateId}`);
  }
}

export async function saveVoter(voter: Partial<VoterRecord> & { id?: string }) {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required');
  const id = voter.id || makeId('vtr');
  const safeName = (voter.fullName || 'Registered Voter').trim().slice(0, 140);
  const finalName = safeName.length >= 2 ? safeName : 'Registered Voter';
  const safeOrgId = (voter.organizationId || 'pending_assignment').slice(0, 128);
  const safeElectionId = (voter.electionId || 'pending_assignment').slice(0, 128);
  const safeVoterNum = (voter.voterNumber || generateVoterNumber()).slice(0, 40);
  try {
    if (voter.id) {
      await updateDoc(doc(db, 'voters', id), {
        organizationId: safeOrgId,
        electionId: safeElectionId,
        voterNumber: safeVoterNum,
        fullName: finalName,
        approvalStatus: voter.approvalStatus || 'pending',
        approvedBy: user.uid,
      });
    } else {
      await setDoc(doc(db, 'voters', id), {
        userId: voter.userId || user.uid,
        organizationId: safeOrgId,
        electionId: safeElectionId,
        voterNumber: safeVoterNum,
        fullName: finalName,
        approvalStatus: voter.approvalStatus || 'pending',
        qrToken: voter.qrToken || `CBQR-${safeVoterNum}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        registeredAt: new Date().toISOString(),
      });
    }
    await logAuditAction(voter.id ? 'Updated Voter' : 'Registered Voter', 'voter', id, `${finalName} (${voter.approvalStatus || 'pending'})`);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `voters/${id}`);
  }
}

export async function updateUserAdmin(userId: string, updates: Partial<UserProfile>) {
  try {
    await updateDoc(doc(db, 'users', userId), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
    await logAuditAction('Updated User Account', 'user', userId, JSON.stringify(updates));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
  }
}

export async function updateUserPrivate(uid: string, updates: Partial<UserPrivateInfo>) {
  try {
    await setDoc(
      doc(db, 'users', uid, 'private', 'pii'),
      {
        uid,
        ...updates,
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/private/pii`);
  }
}

export async function castBallotAtomic(
  election: Election,
  positions: Position[],
  candidates: Candidate[],
  selectedByPosition: Record<string, string[]>,
): Promise<VoteReceipt> {
  const user = auth.currentUser;
  if (!user) throw new Error('Must be signed in to cast a ballot.');

  const lockId = `${election.id}_${user.uid}`;
  const lockRef = doc(db, 'ballotLocks', lockId);
  try {
    const existingLock = await getDoc(lockRef);
    if (existingLock.exists()) {
      throw new Error('You have already cast a ballot in this election.');
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('already cast')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, `ballotLocks/${lockId}`);
  }

  const now = new Date().toISOString();
  const receiptSeed = `${election.id}:${user.uid}:${now}:${Math.random().toString(36).slice(2)}`;
  const hashBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(receiptSeed));
  const receiptHash = Array.from(new Uint8Array(hashBytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
    .slice(0, 24);

  const selectionStrings: string[] = [];
  const summary: { positionTitle: string; candidateNames: string[] }[] = [];
  const chosenCandidateIds: string[] = [];

  positions.forEach((pos) => {
    const pickedIds = selectedByPosition[pos.id] || [];
    const pickedNames: string[] = [];
    pickedIds.forEach((cid) => {
      selectionStrings.push(`${pos.id}:${cid}`);
      chosenCandidateIds.push(cid);
      const cand = candidates.find((c) => c.id === cid);
      if (cand) pickedNames.push(cand.name);
    });
    summary.push({ positionTitle: pos.title, candidateNames: pickedNames });
  });

  const isInvalid = chosenCandidateIds.length === 0;
  const ballotId = makeId('ballot');

  try {
    const batch = writeBatch(db);
    batch.set(lockRef, {
      electionId: election.id,
      voterUid: user.uid,
      receiptHash,
      castAt: now,
    });

    batch.set(doc(db, 'ballots', ballotId), {
      electionId: election.id,
      organizationId: election.organizationId,
      receiptHash,
      isInvalid,
      selections: selectionStrings,
      castAt: now,
    });

    batch.update(doc(db, 'elections', election.id), {
      totalBallotsCast: (election.totalBallotsCast || 0) + 1,
      invalidBallots: (election.invalidBallots || 0) + (isInvalid ? 1 : 0),
      updatedAt: now,
    });

    chosenCandidateIds.forEach((cid) => {
      const cand = candidates.find((c) => c.id === cid);
      if (cand) {
        batch.update(doc(db, 'elections', election.id, 'candidates', cid), {
          voteCount: (cand.voteCount || 0) + 1,
        });
      }
    });

    await batch.commit();
    await logAuditAction('Cast Anonymous Ballot', 'election', election.id, `Receipt ${receiptHash}`);
    await createNotification(user.uid, 'vote_cast', 'Vote Confirmed', `Your ballot for ${election.title} was recorded. Receipt: ${receiptHash}`);

    return {
      electionId: election.id,
      electionTitle: election.title,
      receiptHash,
      castAt: now,
      selectionsSummary: summary,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `ballots/${ballotId}`);
  }
}

export async function saveDebate(debate: Partial<DebateEvent> & { id?: string }) {
  const id = debate.id || makeId('deb');
  try {
    await setDoc(
      doc(db, 'debates', id),
      {
        electionId: debate.electionId || '',
        title: debate.title || 'Candidate Forum',
        scheduledAt: debate.scheduledAt || new Date().toISOString(),
        venue: debate.venue || 'Civic Assembly Hall',
        streamUrl: debate.streamUrl || '',
        speakers: debate.speakers || '',
        status: debate.status || 'scheduled',
        createdAt: debate.createdAt || new Date().toISOString(),
      },
      { merge: true },
    );
    await logAuditAction('Saved Debate Schedule', 'debate', id, debate.title || '');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `debates/${id}`);
  }
}

export async function saveAnnouncement(ann: Partial<Announcement> & { id?: string }) {
  const id = ann.id || makeId('ann');
  try {
    await setDoc(
      doc(db, 'announcements', id),
      {
        electionId: ann.electionId || '',
        organizationId: ann.organizationId || '',
        title: ann.title || 'Commission Bulletin',
        body: ann.body || '',
        category: ann.category || 'Official Notice',
        authorName: ann.authorName || auth.currentUser?.displayName || 'Election Commission',
        publishedAt: ann.publishedAt || new Date().toISOString(),
      },
      { merge: true },
    );
    await logAuditAction('Published Announcement', 'announcement', id, ann.title || '');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `announcements/${id}`);
  }
}

export async function markNotificationRead(id: string) {
  try {
    await updateDoc(doc(db, 'notifications', id), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function saveSystemSettings(settings: SystemSettings) {
  try {
    await setDoc(
      doc(db, 'settings', 'global'),
      {
        ...settings,
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
    await logAuditAction('Updated System Settings', 'settings', 'global', `Maintenance: ${settings.maintenanceMode}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/global');
  }
}

// Explicit one-click sample civic dataset seeding (guarded to <= 10 primary docs per batch)
export async function seedSampleCivicData(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Must be signed in.');
  const now = new Date();
  const isoNow = now.toISOString();
  const inThreeDays = new Date(now.getTime() + 3 * 86400000).toISOString();
  const inTenDays = new Date(now.getTime() + 10 * 86400000).toISOString();

  const orgs: Omit<Organization, 'id'>[] & { id: string }[] = [
    {
      id: 'org_barangay_mabolo',
      name: 'Barangay Mabolo Council',
      type: 'Barangay',
      description: 'Local barangay governance council serving Precincts 1–14.',
      address: 'Mabolo Civic Complex, Cebu City',
      contactEmail: 'comelec@mabolo-civic.org',
      status: 'active',
      createdBy: user.uid,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'org_sk_federation',
      name: 'Sangguniang Kabataan Youth Council',
      type: 'SK',
      description: 'Municipal youth council governing sports, scholarship, and digital literacy programs.',
      address: 'Youth Hub, City Hall Annex',
      contactEmail: 'sk-elections@civicballot.org',
      status: 'active',
      createdBy: user.uid,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'org_coop_visayas',
      name: 'Visayas Multi-Purpose Cooperative',
      type: 'Cooperative',
      description: 'Member-owned credit and agricultural cooperative board elections.',
      address: 'Osmena Blvd, Suite 402',
      contactEmail: 'board@visayascoop.org',
      status: 'active',
      createdBy: user.uid,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
  ];

  const batch1 = writeBatch(db);
  for (const o of orgs) {
    const { id, ...rest } = o;
    batch1.set(doc(db, 'organizations', id), rest);
  }

  // Open Election
  batch1.set(doc(db, 'elections', 'elec_barangay_2026'), {
    organizationId: 'org_barangay_mabolo',
    title: '2026 Barangay & Community Leadership Election',
    description: 'Official online and precinct-verified election for Barangay Executive and Council seats.',
    bannerUrl: '/src/assets/images/election_hero_banner_1796859490608.jpg',
    status: 'open',
    startAt: new Date(now.getTime() - 3600000 * 4).toISOString(),
    endAt: inThreeDays,
    allowQrVoting: true,
    requireFaceVerification: false,
    totalBallotsCast: 142,
    invalidBallots: 3,
    createdBy: user.uid,
    createdAt: isoNow,
    updatedAt: isoNow,
  });

  // Published upcoming election
  batch1.set(doc(db, 'elections', 'elec_coop_2026'), {
    organizationId: 'org_coop_visayas',
    title: '2026 Cooperative Board & Audit Committee Election',
    description: 'Annual general assembly election for Cooperative Directors, Treasurer, and Auditor.',
    bannerUrl: '/src/assets/images/election_hero_banner_1796859490608.jpg',
    status: 'published',
    startAt: inThreeDays,
    endAt: inTenDays,
    allowQrVoting: true,
    requireFaceVerification: true,
    totalBallotsCast: 0,
    invalidBallots: 0,
    createdBy: user.uid,
    createdAt: isoNow,
    updatedAt: isoNow,
  });

  try {
    await batch1.commit();

    // Positions & Candidates for elec_barangay_2026
    const batch2 = writeBatch(db);
    const positions = [
      { id: 'pos_pres', title: 'President / Punong Barangay', description: 'Chief executive presiding over the council.', maxWinners: 1, sortOrder: 1 },
      { id: 'pos_vp', title: 'Vice President', description: 'Presiding officer of legislative sessions.', maxWinners: 1, sortOrder: 2 },
      { id: 'pos_sec', title: 'Secretary', description: 'Official custodian of council minutes and ordinances.', maxWinners: 1, sortOrder: 3 },
      { id: 'pos_treas', title: 'Treasurer', description: 'Chief custodian of civic funds and disbursements.', maxWinners: 1, sortOrder: 4 },
      { id: 'pos_councilor', title: 'Councilor (Kagawad)', description: 'Select up to 2 council representatives.', maxWinners: 2, sortOrder: 5 },
    ];

    for (const p of positions) {
      const { id, ...posData } = p;
      batch2.set(doc(db, 'elections', 'elec_barangay_2026', 'positions', id), {
        electionId: 'elec_barangay_2026',
        ...posData,
        createdAt: isoNow,
      });
    }

    const candidates = [
      {
        id: 'cand_1',
        positionId: 'pos_pres',
        name: 'Elena Villanueva-Reyes',
        party: 'Serbisyo Publiko Coalition',
        ballotNumber: 1,
        photoUrl: '/src/assets/images/candidate_portrait_1_1796859490791.jpg',
        posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
        biography: '12-year civic administrator specializing in flood resilience and transparent e-procurement.',
        platform: 'Real-time barangay budget portal, solar street lighting, and community health clinic expansion.',
        status: 'approved',
        voteCount: 84,
      },
      {
        id: 'cand_2',
        positionId: 'pos_pres',
        name: 'Marco Antonio Navarro',
        party: 'Bayanihan Reform Movement',
        ballotNumber: 2,
        photoUrl: '/src/assets/images/candidate_portrait_3_1796859490421.jpg',
        posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
        biography: 'Cooperative director and neighborhood peace mediator for 9 years.',
        platform: 'Micro-enterprise livelihood grants, youth apprenticeship hubs, and 24/7 emergency response.',
        status: 'approved',
        voteCount: 58,
      },
      {
        id: 'cand_3',
        positionId: 'pos_vp',
        name: 'Clarissa Mendoza-Lim',
        party: 'Serbisyo Publiko Coalition',
        ballotNumber: 1,
        photoUrl: '/src/assets/images/candidate_portrait_2_1796859491165.jpg',
        posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
        biography: 'Educator and former SK Chairperson championing digital literacy.',
        platform: 'Free community Wi-Fi zones, senior citizen tele-health assistance, and youth scholarships.',
        status: 'approved',
        voteCount: 91,
      },
      {
        id: 'cand_4',
        positionId: 'pos_sec',
        name: 'Rafael D. Bautista',
        party: 'Independent',
        ballotNumber: 1,
        photoUrl: '/src/assets/images/candidate_portrait_3_1796859490421.jpg',
        posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
        biography: 'Certified records specialist focused on open public registries.',
        platform: 'Same-day digital barangay clearance issuance and searchable ordinance archive.',
        status: 'approved',
        voteCount: 112,
      },
      {
        id: 'cand_5',
        positionId: 'pos_treas',
        name: 'Teresita Uy-Santos',
        party: 'Serbisyo Publiko Coalition',
        ballotNumber: 1,
        photoUrl: '/src/assets/images/candidate_portrait_1_1796859490791.jpg',
        posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
        biography: 'CPA with 15 years in municipal and cooperative auditing.',
        platform: 'Monthly public cash-flow dashboards and zero-paperwork voucher tracking.',
        status: 'approved',
        voteCount: 118,
      },
      {
        id: 'cand_6',
        positionId: 'pos_councilor',
        name: 'Patricia Mae Alonzo',
        party: 'Kabataan Pag-asa Slate',
        ballotNumber: 1,
        photoUrl: '/src/assets/images/candidate_portrait_2_1796859491165.jpg',
        posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
        biography: 'Environmental engineer leading zero-waste recovery programs.',
        platform: 'Materials recovery facility modernization and urban garden co-ops.',
        status: 'approved',
        voteCount: 79,
      },
      {
        id: 'cand_7',
        positionId: 'pos_councilor',
        name: 'Roberto C. Villamor',
        party: 'Bayanihan Reform Movement',
        ballotNumber: 2,
        photoUrl: '/src/assets/images/candidate_portrait_3_1796859490421.jpg',
        posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
        biography: 'Retired civil engineer and infrastructure volunteer.',
        platform: 'Drainage canal desilting and accessible pedestrian walkways.',
        status: 'approved',
        voteCount: 68,
      },
    ];

    for (const c of candidates) {
      const { id, ...candData } = c;
      batch2.set(doc(db, 'elections', 'elec_barangay_2026', 'candidates', id), {
        electionId: 'elec_barangay_2026',
        organizationId: 'org_barangay_mabolo',
        ...candData,
        createdAt: isoNow,
      });
    }

    batch2.set(doc(db, 'debates', 'deb_barangay_1'), {
      electionId: 'elec_barangay_2026',
      title: 'Town Hall Presidential & Council Debate',
      scheduledAt: new Date(now.getTime() + 86400000).toISOString(),
      venue: 'Mabolo Civic Gymnasium & Livestream',
      streamUrl: 'https://civicballot.org/live/mabolo-townhall',
      speakers: 'Elena Villanueva-Reyes, Marco Antonio Navarro, Clarissa Mendoza-Lim',
      status: 'upcoming',
      createdAt: isoNow,
    });

    batch2.set(doc(db, 'announcements', 'ann_1'), {
      electionId: 'elec_barangay_2026',
      organizationId: 'org_barangay_mabolo',
      title: 'Online Voting Polls Are Now Officially Open',
      body: 'Verified voters may cast their encrypted anonymous ballot online or scan their QR Voter ID at precinct kiosks until polling closes.',
      category: 'Election Started',
      authorName: 'Office of the Election Officer',
      publishedAt: isoNow,
    });

    batch2.set(doc(db, 'voters', `vtr_seed_${user.uid}`), {
      userId: user.uid,
      organizationId: 'org_barangay_mabolo',
      electionId: 'elec_barangay_2026',
      voterNumber: generateVoterNumber(),
      fullName: user.displayName || 'Authorized Voter',
      approvalStatus: 'approved',
      qrToken: `CBQR-MABOLO-${user.uid.slice(0, 6).toUpperCase()}`,
      registeredAt: isoNow,
      approvedBy: user.uid,
    });

    await batch2.commit();
    await logAuditAction('Initialized Sample Civic Data', 'system', 'seed', 'Loaded organizations, elections, positions, candidates, debates, and notices');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seedSampleCivicData');
  }
}
