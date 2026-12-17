import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  getDriveAccessToken,
  handleFirestoreError,
  OperationType,
  reconnectGoogleDrive,
  signInWithGoogle,
  signOutUser,
  SUPER_ADMIN_EMAIL,
} from '../lib/firebase';
import { DEFAULT_PROPERTIES, HO_COMMENT_ONLY_TYPES, type UserProfile, type UserType } from '../types';

export interface RegistrationSelection {
  userType: UserType;
  property: string;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  profileLoading: boolean;
  authError: string | null;
  propertyLockNotice: string | null;
  clearPropertyLockNotice: () => void;
  isSigningIn: boolean;
  driveAccessToken: string | null;
  refreshDriveToken: () => Promise<string>;
  loginWithGoogle: (selection: RegistrationSelection) => Promise<void>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isApproved: boolean;
  canCloseFindings: boolean;
  canAccessAllProperties: boolean;
  canPostComments: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [propertyLockNotice, setPropertyLockNotice] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(() => getDriveAccessToken());

  const pendingRegistrationRef = useRef<RegistrationSelection | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setProfileLoading(false);
        setDriveAccessToken(null);
      } else {
        setProfileLoading(true);
        setDriveAccessToken(getDriveAccessToken());
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const uid = firebaseUser.uid;
    const email = firebaseUser.email || '';
    const userDocRef = doc(db, 'users', uid);
    let creatingProfile = false;

    const unsubscribe = onSnapshot(
      userDocRef,
      async (snapshot) => {
        if (snapshot.exists()) {
          const existing = snapshot.data() as UserProfile;
          const attempted = pendingRegistrationRef.current;
          if (
            attempted &&
            attempted.property &&
            existing.property &&
            attempted.property !== existing.property
          ) {
            setPropertyLockNotice(
              `Your account (${existing.email}) is locked to "${existing.property}". Switching properties at login is disabled; only an Admin can reassign your property.`
            );
          }
          pendingRegistrationRef.current = null;
          setProfile(existing);
          setProfileLoading(false);
          setAuthError(null);
          return;
        }

        if (creatingProfile) return;
        creatingProfile = true;

        try {
          const isSuper = email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
          const chosen = pendingRegistrationRef.current;
          const userType: UserType = isSuper
            ? (chosen?.userType || 'HO - Group Head')
            : (chosen?.userType || 'Property Admin');
          const property = isSuper
            ? (chosen?.property || DEFAULT_PROPERTIES[0].name)
            : (chosen?.property || DEFAULT_PROPERTIES[0].name);

          const newProfile = {
            uid,
            email,
            displayName: (firebaseUser.displayName || email.split('@')[0] || 'User').slice(0, 120),
            photoURL: (firebaseUser.photoURL || '').slice(0, 500),
            role: isSuper ? 'super_admin' : 'user',
            status: isSuper ? 'approved' : 'pending',
            userType,
            property: property.slice(0, 100),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };

          pendingRegistrationRef.current = null;
          await setDoc(userDocRef, newProfile);
        } catch (err) {
          creatingProfile = false;
          setProfileLoading(false);
          try {
            handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
          } catch (wrapped) {
            setAuthError(wrapped instanceof Error ? wrapped.message : 'Failed to initialize user profile.');
          }
        }
      },
      (err) => {
        setProfileLoading(false);
        try {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        } catch (wrapped) {
          setAuthError(wrapped instanceof Error ? wrapped.message : 'Failed to load user profile.');
        }
      }
    );

    return unsubscribe;
  }, [authReady, firebaseUser]);

  const loginWithGoogle = async (selection: RegistrationSelection) => {
    setIsSigningIn(true);
    setAuthError(null);
    setPropertyLockNotice(null);
    pendingRegistrationRef.current = selection;
    try {
      const { accessToken } = await signInWithGoogle();
      setDriveAccessToken(accessToken);
    } catch (err) {
      pendingRegistrationRef.current = null;
      const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.';
      setAuthError(msg);
    } finally {
      setIsSigningIn(false);
    }
  };

  const refreshDriveToken = async (): Promise<string> => {
    const token = await reconnectGoogleDrive();
    setDriveAccessToken(token);
    return token;
  };

  const logout = async () => {
    setAuthError(null);
    setPropertyLockNotice(null);
    setDriveAccessToken(null);
    await signOutUser();
  };

  const isSuperAdmin =
    Boolean(profile && profile.role === 'super_admin' && profile.status === 'approved') ||
    firebaseUser?.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();

  const isAdmin =
    isSuperAdmin ||
    Boolean(profile && (profile.role === 'admin' || profile.role === 'super_admin') && profile.status === 'approved');

  const isApproved =
    isSuperAdmin || Boolean(profile && profile.status === 'approved');

  const isHoReviewer =
    Boolean(profile && profile.status === 'approved' && HO_COMMENT_ONLY_TYPES.includes(profile.userType));

  const canAccessAllProperties = isAdmin || isHoReviewer;

  const canCloseFindings =
    isAdmin ||
    Boolean(profile && profile.status === 'approved' && !HO_COMMENT_ONLY_TYPES.includes(profile.userType));

  const canPostComments = isAdmin || isHoReviewer;

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        profileLoading,
        authError,
        propertyLockNotice,
        clearPropertyLockNotice: () => setPropertyLockNotice(null),
        isSigningIn,
        driveAccessToken,
        refreshDriveToken,
        loginWithGoogle,
        logout,
        isAdmin,
        isSuperAdmin,
        isApproved,
        canCloseFindings,
        canAccessAllProperties,
        canPostComments,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
