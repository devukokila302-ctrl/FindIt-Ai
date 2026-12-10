import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOut = () => signOut(auth);

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Your session is not active. Please sign in and try again.');
  }

  const method = (init.method || 'GET').toUpperCase();
  const isIdempotentGet = method === 'GET' || method === 'HEAD';

  const doRequest = async (forceRefresh: boolean) => {
    const token = await user.getIdToken(forceRefresh);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(input, { ...init, headers });
  };

  try {
    let res = await doRequest(false);
    if (res.status === 401) {
      res = await doRequest(true);
    } else if (isIdempotentGet && (res.status === 502 || res.status === 503 || res.status === 504)) {
      await new Promise((r) => setTimeout(r, 600));
      res = await doRequest(false);
    }
    return res;
  } catch (err) {
    if (err instanceof TypeError && isIdempotentGet) {
      await new Promise((r) => setTimeout(r, 600));
      try {
        const retryRes = await doRequest(false);
        if (retryRes.status === 401) {
          return await doRequest(true);
        }
        return retryRes;
      } catch (retryErr) {
        err = retryErr;
      }
    }

    if (err instanceof TypeError) {
      const onlineHint =
        typeof navigator !== 'undefined' && !navigator.onLine
          ? 'You appear to be offline.'
          : 'The connection to the FindIt AI server was interrupted or timed out.';
      throw new Error(`Network request failed: ${onlineHint} Please try again.`);
    }
    throw err;
  }
}
