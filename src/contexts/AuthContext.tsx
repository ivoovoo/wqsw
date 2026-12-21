import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import {
  checkIsCloudAdmin,
  syncGoogleUserProfile,
  updateCloudUserProfile,
} from '../services/cloudStore';
import type { EditableUserProfile, UserProfileData } from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfileData | null;
  authReady: boolean;
  isCloudAdmin: boolean;
  signingIn: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  saveUserProfile: (patch: EditableUserProfile) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileData | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isCloudAdmin, setIsCloudAdmin] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const [syncedProfile, adminFlag] = await Promise.all([
            syncGoogleUserProfile(nextUser),
            checkIsCloudAdmin(nextUser),
          ]);
          setProfile(syncedProfile);
          setIsCloudAdmin(adminFlag);
        } catch (err) {
          console.error('Profile sync error:', err);
          setProfile({
            uid: nextUser.uid,
            displayName: nextUser.displayName || nextUser.email?.split('@')[0] || 'WQSW User',
            email: nextUser.email || '',
            photoURL: nextUser.photoURL || '',
            bio: '',
            customInstructions: '',
            defaultModel: 'pro',
            responseStyle: 'balanced',
            preferredLanguage: 'en',
            accentColor: 'zinc',
            requestCount: 0,
            createdAt: new Date().toISOString(),
            lastActiveAt: new Date().toISOString(),
          });
          setIsCloudAdmin(false);
        }
      } else {
        setProfile(null);
        setIsCloudAdmin(false);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Google sign-in window was closed. Please try again.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups and try again.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const signOutUser = async () => {
    await signOut(auth);
  };

  const saveUserProfile = async (patch: EditableUserProfile) => {
    if (!user) return;
    const saved = await updateCloudUserProfile(user, patch);
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            ...saved,
            lastActiveAt: new Date().toISOString(),
          }
        : null
    );
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        isCloudAdmin,
        signingIn,
        authError,
        signInWithGoogle,
        signOutUser,
        saveUserProfile,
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
