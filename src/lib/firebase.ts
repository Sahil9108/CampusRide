import { initializeApp, getApps, getApp, type FirebaseOptions } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { getDatabase, type Database } from 'firebase/database';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import appletConfig from '../../firebase-applet-config.json';
import type { InstitutionConfig } from '../types/production';

const env = import.meta.env as Record<string, string | undefined>;

export const INSTITUTION_CONFIG: InstitutionConfig = {
  name: env.VITE_INSTITUTION_NAME?.trim() || 'Oriental University, Indore',
  shortName: env.VITE_INSTITUTION_SHORT?.trim() || 'Oriental University',
  appEnv:
    env.VITE_APP_ENV === 'production' || env.VITE_APP_ENV === 'staging'
      ? env.VITE_APP_ENV
      : 'development',
};

const resolvedDatabaseId =
  env.VITE_FIREBASE_DATABASE_ID?.trim() || appletConfig.firestoreDatabaseId;

const resolvedDatabaseUrl =
  env.VITE_FIREBASE_DATABASE_URL?.trim() || undefined;

const firebaseOptions: FirebaseOptions = {
  apiKey: env.VITE_FIREBASE_API_KEY?.trim() || appletConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || appletConfig.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID?.trim() || appletConfig.projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || appletConfig.storageBucket,
  messagingSenderId:
    env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || appletConfig.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID?.trim() || appletConfig.appId,
  ...(resolvedDatabaseUrl ? { databaseURL: resolvedDatabaseUrl } : {}),
};

export const app = getApps().length ? getApp() : initializeApp(firebaseOptions);

// Optional Firebase App Check (reCAPTCHA Enterprise) — activates automatically when site key is configured.
const recaptchaSiteKey = env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY?.trim();
if (typeof window !== 'undefined' && recaptchaSiteKey) {
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('App Check initialization skipped:', err);
  }
}

export const db = resolvedDatabaseId
  ? getFirestore(app, resolvedDatabaseId)
  : getFirestore(app);

// Optional Realtime Database instance for dual-phone high-frequency GPS telemetry.
export const rtdb: Database | null = resolvedDatabaseUrl
  ? getDatabase(app, resolvedDatabaseUrl)
  : null;

export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOut = () => signOut(auth);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();
