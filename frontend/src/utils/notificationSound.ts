// frontend/src/utils/notificationSound.ts

export type SoundPreference = 'default' | 'chime' | 'bell' | 'ding' | 'silent';

export const SOUND_SOURCES: Record<Exclude<SoundPreference, 'silent'>, string> = {
  default: '/sounds/default.mp3',
  chime:   '/sounds/chime.mp3',
  bell:    '/sounds/bell.mp3',
  ding:    '/sounds/ding.mp3',
};

type SoundKey = Exclude<SoundPreference, 'silent'>;

let ctx: AudioContext | null = null;
let primed = false;
let lastPlayedAt = 0;
const buffers = new Map<SoundKey, Promise<AudioBuffer | null>>();

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (ctx) return ctx;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    return ctx;
  } catch (err) {
    console.warn('[notificationSound] Failed to create AudioContext:', err);
    return null;
  }
}

function loadBuffer(key: SoundKey): Promise<AudioBuffer | null> {
  const existing = buffers.get(key);
  if (existing) return existing;

  const audioCtx = getCtx();
  if (!audioCtx) return Promise.resolve(null);

  const promise = fetch(SOUND_SOURCES[key])
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    })
    .then(
      (ab) =>
        new Promise<AudioBuffer>((res, rej) => {
          audioCtx.decodeAudioData(ab, res, rej);
        }),
    )
    .catch((err) => {
      buffers.delete(key);
      console.warn('[notificationSound] Failed to load/decode buffer:', key, err);
      return null;
    });

  buffers.set(key, promise);
  return promise;
}

/**
 * Unlocks/resumes Web Audio on user gestures and primes decoded notification buffers.
 * Called on every pointer/key/touch gesture so recovery works even if an earlier attempt failed.
 */
export function unlockAudio() {
  if (typeof window === 'undefined') return;
  const audioCtx = getCtx();
  if (!audioCtx) return;

  if (audioCtx.state !== 'running') {
    audioCtx.resume().catch(() => {});
  }

  if (!primed) {
    primed = true;
    try {
      const silentBuffer = audioCtx.createBuffer(1, 1, 22050);
      const source = audioCtx.createBufferSource();
      source.buffer = silentBuffer;
      source.connect(audioCtx.destination);
      source.start(0);
    } catch (err) {
      console.debug('[notificationSound] Silent prime note:', err);
    }

    (Object.keys(SOUND_SOURCES) as SoundKey[]).forEach((k) => {
      void loadBuffer(k);
    });
  }
}

function attachGestureListeners() {
  if (typeof window === 'undefined') return;
  const events = ['pointerdown', 'keydown', 'touchstart'] as const;
  events.forEach((evt) => {
    window.addEventListener(evt, unlockAudio, { capture: true, passive: true });
  });
}

if (typeof window !== 'undefined') {
  attachGestureListeners();
}

/**
 * Plays the chosen notification sound preference via Web Audio (with HTMLAudioElement fallback).
 * Ignores 'silent', falls back to 'default', throttles rapid duplicates, and never throws.
 */
export async function playNotificationSound(pref?: string, options?: { force?: boolean }): Promise<void> {
  try {
    if (!pref || pref === 'silent' || typeof window === 'undefined') {
      return;
    }

    const now = Date.now();
    if (!options?.force && now - lastPlayedAt < 2000) {
      return;
    }
    lastPlayedAt = now;

    const key: SoundKey = pref in SOUND_SOURCES ? (pref as SoundKey) : 'default';

    // Ensure Web Audio is unlocked/resumed if triggered from a user gesture (e.g. Test button)
    unlockAudio();

    const audioCtx = getCtx();
    if (audioCtx) {
      if ((audioCtx.state as string) === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }

      if (audioCtx.state === 'running') {
        const buffer = await loadBuffer(key);
        if (buffer) {
          const source = audioCtx.createBufferSource();
          const gain = audioCtx.createGain();
          gain.gain.value = 1;
          source.buffer = buffer;
          source.connect(gain);
          gain.connect(audioCtx.destination);
          source.start(0);
          return;
        }
      }
    }

    const a = new Audio(SOUND_SOURCES[key]);
    a.volume = 1;
    await a.play().catch((err) => {
      console.warn('[notificationSound] play() rejected', key, err);
    });
  } catch (err) {
    console.warn('[notificationSound] Unexpected error playing sound:', err);
  }
}

// ── Singleton Service Worker message listener (prevents double registration under React StrictMode) ──
let isSwListenerRegistered = false;

export function initNotificationSoundListener() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (isSwListenerRegistered) return;
  isSwListenerRegistered = true;

  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    if (event.data?.type === 'PLAY_NOTIFICATION_SOUND') {
      const sound = event.data?.sound;
      console.log('[notificationSound] Received PLAY_NOTIFICATION_SOUND from SW:', sound);
      void playNotificationSound(sound);
    }
  });

  try {
    navigator.serviceWorker.startMessages?.();
  } catch {}
}

// Auto-register listener once
if (typeof window !== 'undefined') {
  initNotificationSoundListener();
}
