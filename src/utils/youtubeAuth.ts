import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
YOUTUBE_SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
// In-memory access token cache only (never persisted to localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

export interface ConnectedYouTubeChannel {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount?: string;
}

export interface YouTubeUploadResult {
  videoId: string;
  watchUrl: string;
  studioUrl: string;
  title: string;
  privacyStatus: 'private' | 'unlisted' | 'public';
  channelTitle: string;
  uploadedAt: string;
}

export const initYouTubeAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const getYouTubeAccessToken = (): string | null => cachedAccessToken;

export const fetchConnectedYouTubeChannel = async (
  accessToken: string
): Promise<ConnectedYouTubeChannel | null> => {
  try {
    const resp = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    const item = Array.isArray(data?.items) ? data.items[0] : null;
    if (!item) return null;
    return {
      id: String(item.id || ''),
      title: String(item.snippet?.title || 'YouTube Channel'),
      customUrl: item.snippet?.customUrl ? String(item.snippet.customUrl) : undefined,
      thumbnailUrl:
        item.snippet?.thumbnails?.default?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        undefined,
      subscriberCount: item.statistics?.subscriberCount
        ? String(item.statistics.subscriberCount)
        : undefined,
    };
  } catch {
    return null;
  }
};

export const signInWithGoogleForYouTube = async (): Promise<{
  user: User;
  accessToken: string;
  channel: ConnectedYouTubeChannel | null;
}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain a YouTube access token from Google sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    const channel = await fetchConnectedYouTubeChannel(cachedAccessToken);
    return {
      user: result.user,
      accessToken: cachedAccessToken,
      channel,
    };
  } finally {
    isSigningIn = false;
  }
};

export const logoutYouTubeAuth = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};

export const uploadVideoToYouTube = async (options: {
  accessToken: string;
  videoBlob: Blob;
  title: string;
  description: string;
  tags?: string[];
  privacyStatus: 'private' | 'unlisted' | 'public';
  containsSyntheticMedia: boolean;
  channelTitleFallback?: string;
  onProgress?: (pct: number) => void;
}): Promise<YouTubeUploadResult> => {
  const {
    accessToken,
    videoBlob,
    title,
    description,
    tags = [],
    privacyStatus,
    containsSyntheticMedia,
    channelTitleFallback = 'kattamanik',
    onProgress,
  } = options;

  const cleanTitle = title.trim().slice(0, 95) || 'Katta Manik AI Video';
  const cleanDescription = description.trim().slice(0, 4800);
  const cleanTags = tags
    .map((t) => t.replace(/^#/, '').trim())
    .filter(Boolean)
    .slice(0, 20);

  const metadata = {
    snippet: {
      title: cleanTitle,
      description: cleanDescription,
      tags: cleanTags,
      categoryId: '22', // People & Blogs / Entertainment
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia,
    },
  };

  // Step 1: Initiate YouTube Data API v3 Resumable Upload session
  const initResp = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(videoBlob.size),
        'X-Upload-Content-Type': videoBlob.type || 'video/webm',
      },
      body: JSON.stringify(metadata),
    }
  );

  if (!initResp.ok) {
    let errDetail = `YouTube upload init failed (${initResp.status})`;
    try {
      const errJson = await initResp.json();
      const apiMsg = errJson?.error?.message;
      if (apiMsg) errDetail = apiMsg;
    } catch {
      // keep default message
    }
    if (initResp.status === 401) {
      cachedAccessToken = null;
      throw new Error('Your Google YouTube session expired. Please sign in with Google again at Desk 07.');
    }
    throw new Error(errDetail);
  }

  const uploadUrl = initResp.headers.get('location') || initResp.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return an upload session URL.');
  }

  // Step 2: PUT the rendered video blob directly to YouTube with real progress updates
  const uploadedData = await new Promise<{ id?: string; snippet?: { title?: string; channelTitle?: string } }>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
      xhr.setRequestHeader('Content-Type', videoBlob.type || 'video/webm');

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress?.(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(100);
          try {
            resolve(JSON.parse(xhr.responseText || '{}'));
          } catch {
            resolve({});
          }
        } else {
          let errMsg = `YouTube video upload failed (${xhr.status})`;
          try {
            const parsed = JSON.parse(xhr.responseText || '{}');
            if (parsed?.error?.message) errMsg = parsed.error.message;
          } catch {
            // keep default message
          }
          reject(new Error(errMsg));
        }
      };

      xhr.onerror = () => {
        reject(new Error('Network error while uploading video to YouTube.'));
      };

      xhr.send(videoBlob);
    }
  );

  const videoId = String(uploadedData?.id || '').trim();
  if (!videoId) {
    throw new Error('YouTube upload finished without returning a Video ID.');
  }

  return {
    videoId,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    studioUrl: `https://studio.youtube.com/video/${videoId}/edit`,
    title: String(uploadedData?.snippet?.title || cleanTitle),
    privacyStatus,
    channelTitle: String(uploadedData?.snippet?.channelTitle || channelTitleFallback),
    uploadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
};
