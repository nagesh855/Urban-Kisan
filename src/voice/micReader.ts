/**
 * Reads raw microphone samples from a MediaStream.
 *
 * Browsers keep an AudioContext suspended until the page has been clicked or tapped once,
 * so a ScriptProcessor-based reader hears nothing on a fresh page load. Chrome and Edge
 * offer MediaStreamTrackProcessor, which reads the microphone track directly and is not
 * blocked that way: "Kisan" is then heard without any click. Other browsers fall back to
 * the AudioContext reader (which needs that first tap).
 */

export interface MicReader {
  stop: () => void;
  /** The fallback AudioContext, if used (so a tap can resume it). */
  context: AudioContext | null;
}

type FrameHandler = (samples: Float32Array, sampleRate: number) => void;

interface AudioDataLike {
  numberOfFrames: number;
  sampleRate: number;
  copyTo: (destination: Float32Array, options: { planeIndex: number; format: string }) => void;
  close: () => void;
}

type TrackProcessorCtor = new (init: { track: MediaStreamTrack }) => {
  readable: ReadableStream<AudioDataLike>;
};

/** Calls onFrame with mono float samples, about `frameSize` samples at a time. */
export function startMicReader(stream: MediaStream, frameSize: number, onFrame: FrameHandler): MicReader {
  const track = stream.getAudioTracks()[0];
  const Processor = (window as unknown as { MediaStreamTrackProcessor?: TrackProcessorCtor }).MediaStreamTrackProcessor;

  if (track && Processor) {
    let stopped = false;
    const reader = new Processor({ track }).readable.getReader();
    let pending: Float32Array[] = [];
    let pendingLength = 0;
    const pump = async () => {
      try {
        while (!stopped) {
          const { value, done } = await reader.read();
          if (done || !value) break;
          try {
            const samples = new Float32Array(value.numberOfFrames);
            value.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
            pending.push(samples);
            pendingLength += samples.length;
            if (pendingLength >= frameSize) {
              const frame = new Float32Array(pendingLength);
              let offset = 0;
              for (const part of pending) {
                frame.set(part, offset);
                offset += part.length;
              }
              pending = [];
              pendingLength = 0;
              if (!stopped) onFrame(frame, value.sampleRate);
            }
          } finally {
            value.close();
          }
        }
      } catch {
        // The track ended or the reader was cancelled.
      }
    };
    void pump();
    return {
      context: null,
      stop: () => {
        stopped = true;
        void reader.cancel().catch(() => undefined);
      },
    };
  }

  // Fallback: AudioContext + ScriptProcessor (works after the first tap on the page).
  const context = new AudioContext();
  if (context.state === 'suspended') void context.resume().catch(() => undefined);
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(frameSize >= 4096 ? 4096 : 2048, 1, 1);
  processor.onaudioprocess = (event) => onFrame(event.inputBuffer.getChannelData(0), context.sampleRate);
  source.connect(processor);
  processor.connect(context.destination);
  return {
    context,
    stop: () => {
      processor.onaudioprocess = null;
      processor.disconnect();
      source.disconnect();
      void context.close().catch(() => undefined);
    },
  };
}
