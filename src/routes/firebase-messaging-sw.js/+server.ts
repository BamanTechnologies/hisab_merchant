import { env } from '$env/dynamic/public';
import type { RequestHandler } from './$types';

// Firebase registers /firebase-messaging-sw.js by default. It's generated here rather than kept in
// static/ so the Firebase project comes from the deployment's env vars, not from the source.
export const GET: RequestHandler = () => {
	const firebaseConfig = {
		apiKey: env.PUBLIC_FIREBASE_API_KEY,
		authDomain: env.PUBLIC_FIREBASE_AUTH_DOMAIN,
		projectId: env.PUBLIC_FIREBASE_PROJECT_ID,
		storageBucket: env.PUBLIC_FIREBASE_STORAGE_BUCKET,
		messagingSenderId: env.PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
		appId: env.PUBLIC_FIREBASE_APP_ID
	};

	const script = `importScripts(
  "https://www.gstatic.com/firebasejs/12.17.1/firebase-app-compat.js",
);
importScripts(
  "https://www.gstatic.com/firebasejs/12.17.1/firebase-messaging-compat.js",
);

firebase.initializeApp(${JSON.stringify(firebaseConfig)});

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  console.log("[PushNotification] background message received:", payload);
  const { title, body } = payload.notification ?? {};
  const notificationOptions = {
    body: body ?? "",
    icon: "/logonew.png",
    sound: "/notification-sound.wav",
  };
  self.registration.showNotification(title ?? "Bamanstock", notificationOptions);

  self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((clients) => {
      clients.forEach((client) => client.postMessage({ type: "FCM_MESSAGE", payload }));
    });
});
`;

	return new Response(script, {
		headers: {
			'Content-Type': 'application/javascript; charset=utf-8',
			'Cache-Control': 'no-cache'
		}
	});
};
