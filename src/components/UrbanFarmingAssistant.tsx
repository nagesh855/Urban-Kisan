import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

/**
 * Floating Urban Farming AI avatar (bottom-right, ~80px, decoration only).
 *
 * The artwork is the approved avatar. Its frames are split into stacked layers,
 * all the same size so they line up exactly:
 *   avatar-base.png        eyes open, mouth closed (the listening face)
 *   avatar-eyes-closed.png only the eyelids-closed pixels (blink overlay)
 *   avatar-mouth-1.png     mouth half parted (speaking overlay)
 *   avatar-mouth-2.png     mouth parted, the most it ever opens (still less than the original frame)
 *
 * Behaviour
 * - Eyes: one smooth blink (~160ms) every 5-7s in every state. Only the eyelid layer fades;
 *   the avatar itself never scales or moves.
 * - Mouth: closed unless voiceState === 'speaking' AND AI audio is playing right now.
 *   Its opening follows the loudness of the playing audio relative to the voice's own recent
 *   peak, so it visibly moves whatever the playback volume, and never opens wide.
 *   It closes the moment speaking ends.
 * - Glow: soft breathing glow while idle/listening; while speaking the glow follows the mouth.
 */

export type AvatarVoiceState = 'idle' | 'listening' | 'processing' | 'speaking' | 'error';

type Props = {
  voiceState: AvatarVoiceState;
  active?: boolean;
  /**
   * RMS level (0..1) of the AI audio playing now. 0 = nothing playing.
   * null = audio is playing but cannot be measured (browser speech fallback).
   */
  getOutputLevel?: () => number | null;
  /** Tap on the avatar: start a conversation. */
  onActivate?: () => void;
  /** Sit higher (above the farmer pages' bottom navigation). */
  raised?: boolean;
  /** During a conversation Kisan's face is shown large in the middle, like a video call. */
  big?: boolean;
};

const ASSET_DIR = '/image/avatar';

// Display: cover the circle; the layer stack is statically zoomed onto the face so the eyes
// and mouth stay readable at 80px. (Display only: the image files are not cropped.)
const FACE_ZOOM = 1.5;
const FACE_ORIGIN = '55% 44%';
const LAYER_CLASS =
  'pointer-events-none absolute inset-0 h-full w-full select-none object-cover';
const LAYER_STYLE: CSSProperties = { objectPosition: '55% 45%' };

const BLINK_MIN_MS = 5000;
const BLINK_MAX_MS = 7000;
const BLINK_CLOSE_MS = 60;
const BLINK_HOLD_MS = 40;
const BLINK_OPEN_MS = 70;

// Mouth tuning. The level is normalised against a decaying peak of the current answer,
// so quiet and loud Gemini voices both produce clear (but small) mouth movement.
const SILENCE_RMS = 0.006; // below this the audio is a pause between words
const MIN_PEAK = 0.03; // keeps near-silent audio from being amplified into big motion
const PEAK_DECAY = 0.995; // per frame (~2.5s half-life at 60fps)
const ATTACK = 0.22; // per-frame smoothing when opening
const RELEASE = 0.25; // per-frame smoothing when closing between syllables

const GLOW_IDLE_CLASS = 'ufa-avatar-breathe';
const glowShadow = (strength: number) =>
  `0 0 ${12 + strength * 14}px ${2 + strength * 4}px rgba(34,197,94,${0.45 + strength * 0.4})`;

export default function UrbanFarmingAssistant({ voiceState, active = false, getOutputLevel, onActivate, raised = false, big = false }: Props) {
  type FarmerPhase = 'hidden' | 'entering' | 'listening' | 'thinking' | 'speaking' | 'exiting';
  const [phase, setPhase] = useState<FarmerPhase>('hidden');
  const wasActiveRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const enterTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (active && !wasActiveRef.current) {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      setPhase('entering');
      enterTimerRef.current = window.setTimeout(() => {
        enterTimerRef.current = null;
        setPhase('listening');
      }, 1100);
    } else if (active) {
      if (enterTimerRef.current === null) {
        setPhase(voiceState === 'speaking' ? 'speaking' : voiceState === 'processing' ? 'thinking' : 'listening');
      }
    } else if (wasActiveRef.current) {
      setPhase('exiting');
      exitTimerRef.current = window.setTimeout(() => setPhase('hidden'), 1050);
    } else {
      setPhase('hidden');
    }

    wasActiveRef.current = active;
  }, [active, voiceState]);

  useEffect(() => () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (enterTimerRef.current !== null) window.clearTimeout(enterTimerRef.current);
  }, []);

  const eyesRef = useRef<HTMLImageElement>(null);
  const mouth1Ref = useRef<HTMLImageElement>(null);
  const mouth2Ref = useRef<HTMLImageElement>(null);
  const mouthRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const getLevelRef = useRef(getOutputLevel);
  getLevelRef.current = getOutputLevel;

  // ---- Eye blink: independent of voice state, runs for the life of the component ----
  useEffect(() => {
    const timers: number[] = [];
    const setEyes = (opacity: number, ms: number, easing: string) => {
      const el = eyesRef.current;
      if (!el) return;
      el.style.transition = `opacity ${ms}ms ${easing}`;
      el.style.opacity = String(opacity);
    };
    const schedule = () => {
      const wait = BLINK_MIN_MS + Math.random() * (BLINK_MAX_MS - BLINK_MIN_MS);
      timers.push(
        window.setTimeout(() => {
          setEyes(1, BLINK_CLOSE_MS, 'ease-in');
          timers.push(
            window.setTimeout(() => {
              setEyes(0, BLINK_OPEN_MS, 'ease-out');
              schedule();
            }, BLINK_CLOSE_MS + BLINK_HOLD_MS)
          );
        }, wait)
      );
    };
    schedule();
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, []);

  // ---- Mouth: animates only while speaking, driven by the real playback level ----
  // Layout effect: when speaking ends, the mouth is closed before the next paint.
  useLayoutEffect(() => {
    const m1 = mouth1Ref.current;
    const m2 = mouth2Ref.current;
    const box = frameRef.current;
    const apply = (open: number) => {
      // 0..0.5 fades in the half-parted mouth, 0.5..1 blends to the parted one.
      if (m1) m1.style.opacity = String(Math.min(1, open * 2));
      if (m2) m2.style.opacity = String(Math.max(0, open * 2 - 1));
      if (mouthRef.current) {
        mouthRef.current.style.transform = `translateX(-50%) scaleY(${0.25 + open * 0.75})`;
        mouthRef.current.style.opacity = String(open > 0.02 ? 1 : 0.7);
      }
    };

    if (voiceState !== 'speaking') {
      apply(0); // close immediately
      if (box) {
        box.style.boxShadow = '';
        box.classList.add(GLOW_IDLE_CLASS);
      }
      return undefined;
    }

    box?.classList.remove(GLOW_IDLE_CLASS);
    let open = 0;
    let peak = MIN_PEAK;
    let frame = 0;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const level = getLevelRef.current ? getLevelRef.current() : 0;
      let target: number;
      if (level === null) {
        // Speech audio with no measurable signal: gentle, slow syllable-like motion.
        const t = (now - startedAt) / 1000;
        target = 0.3 + 0.25 * Math.sin(t * 2 * Math.PI * 2.1) * (0.6 + 0.4 * Math.sin(t * 2.7));
      } else {
        peak = Math.max(level, peak * PEAK_DECAY, MIN_PEAK);
        target = level < SILENCE_RMS ? 0 : (level - SILENCE_RMS) / (peak * 0.8 - SILENCE_RMS);
      }
      target = Math.max(0, Math.min(1, target));
      open += (target - open) * (target > open ? ATTACK : RELEASE);
      if (open < 0.02) open = 0;
      apply(open);
      if (box) box.style.boxShadow = glowShadow(open);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      apply(0);
      if (box) box.style.boxShadow = '';
    };
  }, [voiceState]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={frameRef}
      role="button"
      tabIndex={-1}
      aria-label="Talk to Kisan"
      title="Talk to Kisan"
      data-voice-ignore=""
      onClick={onActivate}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') onActivate?.();
      }}
      className={`fixed z-[70] cursor-pointer overflow-hidden rounded-full bg-black transition-all duration-500 ${
        big
          ? 'inset-x-0 mx-auto top-[9vh] h-52 w-52 sm:h-64 sm:w-64'
          : `right-5 h-20 w-20 ${raised ? 'bottom-[9.5rem]' : 'bottom-5'}`
      } ${GLOW_IDLE_CLASS} kisan-circular ${
        phase === 'hidden' ? 'kisan-circular-hidden' : ''
      } ${phase === 'entering' ? 'kisan-circular-entering' : ''} ${
        phase === 'exiting' ? 'kisan-circular-exiting' : ''
      } ${phase === 'speaking' ? 'kisan-circular-speaking' : ''}`}
      style={{ boxShadow: glowShadow(0) }}
    >
      <style>{`
        @keyframes ufaBreathe {
          0%, 100% { box-shadow: ${glowShadow(0)}; }
          50% { box-shadow: ${glowShadow(0.45)}; }
        }
        .kisan-circular-hidden {
          visibility: visible;
          opacity: 1;
          pointer-events: auto;
          transform: scale(1);
        }
        .kisan-circular-entering {
          visibility: visible;
          opacity: 1;
          pointer-events: auto;
          animation: kisanAvatarIn .45s cubic-bezier(.18,.72,.22,1) both;
        }
        .kisan-circular-exiting {
          visibility: visible;
          opacity: 1;
          pointer-events: none;
          animation: kisanAvatarOut .45s ease-in both;
        }
        @keyframes kisanAvatarIn {
          0% { opacity: 0; visibility: visible; transform: scale(.78); }
          100% { opacity: 1; visibility: visible; transform: scale(1); }
        }
        @keyframes kisanAvatarOut {
          0% { opacity: 1; visibility: visible; transform: scale(1); }
          100% { opacity: 0; visibility: hidden; transform: scale(.78); }
        }
        .${GLOW_IDLE_CLASS} { animation: ufaBreathe 3.2s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .${GLOW_IDLE_CLASS} { animation: none; } }
      `}</style>
      <div
        className="absolute inset-0"
        style={{ transform: `scale(${FACE_ZOOM})`, transformOrigin: FACE_ORIGIN }}
      >
        <img src={`${ASSET_DIR}/avatar-base.png`} alt="" draggable={false} className={LAYER_CLASS} style={LAYER_STYLE} />
        <img ref={mouth1Ref} src={`${ASSET_DIR}/avatar-mouth-1.png`} alt="" draggable={false} className={LAYER_CLASS} style={{ ...LAYER_STYLE, opacity: 0 }} />
        <img ref={mouth2Ref} src={`${ASSET_DIR}/avatar-mouth-2.png`} alt="" draggable={false} className={LAYER_CLASS} style={{ ...LAYER_STYLE, opacity: 0 }} />
        <img ref={eyesRef} src={`${ASSET_DIR}/avatar-eyes-closed.png`} alt="" draggable={false} className={LAYER_CLASS} style={{ ...LAYER_STYLE, opacity: 0 }} />
      </div>
    </div>,
    document.body
  );
}
