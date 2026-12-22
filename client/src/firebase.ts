import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import { getAuth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: 'AIzaSyAKYo79VWbpl-U6six5UXPNTQXhdHkObs4',
  authDomain: 'studyquest-417fa.firebaseapp.com',
  databaseURL: 'https://studyquest-417fa-default-rtdb.firebaseio.com',
  projectId: 'studyquest-417fa',
  storageBucket: 'studyquest-417fa.firebasestorage.app',
  messagingSenderId: '575965053876',
  appId: '1:575965053876:web:c5436e40a10eb90fafe8e1',
  measurementId: 'G-N4KXTVZB6R',
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const analyticsPromise =
  typeof window !== 'undefined'
    ? isSupported()
        .then((ok) => (ok ? getAnalytics(app) : null))
        .catch(() => null)
    : Promise.resolve(null);
