import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
// Read at runtime (not baked into the build) so one image serves any Firebase project.
import { env } from '$env/dynamic/public';

export const firebaseConfig = {
  apiKey: env.PUBLIC_FIREBASE_API_KEY,
  authDomain: env.PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: env.PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: env.PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.PUBLIC_FIREBASE_APP_ID,
  measurementId: env.PUBLIC_FIREBASE_MEASUREMENT_ID,
};

export const firebaseVapidKey = env.PUBLIC_FIREBASE_VAPID_KEY;

export function getFirebaseApp(): FirebaseApp {
  const apps = getApps();
  return apps.length ? (apps[0] as FirebaseApp) : initializeApp(firebaseConfig);
}