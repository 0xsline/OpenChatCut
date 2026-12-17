import { initializeApp } from 'firebase/app';
import {
  getAuth, GoogleAuthProvider,
  signInWithPopup,
  signOut,
  setPersistence,
  browserLocalPersistence
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: "AIzaSyAFMmwLA6zyQVEg7Np3SAQrl40NBYq_Oew",
  authDomain: "taovideo-2ec89.firebaseapp.com",
  projectId: "taovideo-2ec89",
  storageBucket: "taovideo-2ec89.firebasestorage.app",
  messagingSenderId: "20837881877",
  appId: "1:20837881877:web:e6c8fb1f0e58111d13d61c",
  measurementId: "G-DS24MMN9B9",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Keep the Google session across tab and browser restarts. If storage is
// unavailable, Firebase's in-memory default still allows the current visit.
export const authReady = setPersistence(auth, browserLocalPersistence).catch((error: any) => {
  console.warn('[Auth] Could not enable persistent browser session:', error?.code || error?.message);
});

// Popup flow: avoids a redirect URI tied to the custom Hosting domain.
export async function signInWithGoogle() {
  await authReady;
  const result = await signInWithPopup(auth, googleProvider);
  const idToken = await result.user.getIdToken();
  return { user: result.user, idToken };
}

export async function firebaseSignOut() {
  await authReady;
  await signOut(auth);
}
