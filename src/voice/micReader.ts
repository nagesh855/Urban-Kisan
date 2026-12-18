
/**
 * Reliable microphone reader for Kisan voice assistant.
 * Uses MediaStreamTrackProcessor when available.
 * Automatically falls back to AudioContext if it fails.
 */

export interface MicReader {
  stop: () => void;
  context: AudioContext | null;
}

type FrameHandler = (samples: Float32Array, sampleRate: number) => void;

interface AudioDataLike {
  numberOfFrames: number;
  sampleRate: number;
  copyTo: (
    destination: Float32Array,
    options: { planeIndex: number; format: string }
  ) => void;
  close: () => void;
}

type TrackProcessorCtor = new (init: {
  track: MediaStreamTrack;
}) => {
  readable: ReadableStream<AudioDataLike>;
};

export function startMicReader(
  stream: MediaStream,
  frameSize: number,
  onFrame: FrameHandler
): MicReader {
  const track = stream.getAudioTracks()[0];

  let stopped = false;
  let fallbackStarted = false;
  let context: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let reader: ReadableStreamDefaultReader<AudioDataLike> | null = null;

  const result: MicReader = {
    context: null,
    stop: () => {
      if (stopped) return;
      stopped = true;

      if (reader) {
        void reader.cancel().catch(() => undefined);
        reader = null;
      }

      if (processor) {
        processor.onaudioprocess = null;
        processor.disconnect();
        processor = null;
      }

      if (source) {
        source.disconnect();
        source = null;
      }

      if (context) {
        void context.close().catch(() => undefined);
        context = null;
        result.context = null;
      }
    },
  };

  const startFallback = () => {
    if (stopped || fallbackStarted || !stream.active) return;

    fallbackStarted = true;

    try {
      context = new AudioContext();
      result.context = context;

      if (context.state === 'suspended') {
        void context.resume().catch((error) => {
          console.warn('[Kisan Mic] AudioContext resume failed:', error);
        });
      }

      source = context.createMediaStreamSource(stream);
      processor = context.createScriptProcessor(
        Math.max(256, Math.min(frameSize, 4096)),
        1,
        1
      );

      processor.onaudioprocess = (event) => {
        if (stopped) return;
        try {
          const input = event.inputBuffer.getChannelData(0);
          onFrame(new Float32Array(input), context!.sampleRate);
        } catch (error) {
          console.error('[Kisan Mic] Frame processing failed:', error);
        }
      };

      source.connect(processor);
      processor.connect(context.destination);

      console.log('[Kisan Mic] AudioContext microphone reader started');
    } catch (error) {
      console.error('[Kisan Mic] AudioContext fallback failed:', error);
    }
  };

  const Processor = (
    window as unknown as {
      MediaStreamTrackProcessor?: TrackProcessorCtor;
    }
  ).MediaStreamTrackProcessor;

  if (track && Processor) {
    try {
      const trackProcessor = new Processor({ track });
      reader = trackProcessor.readable.getReader();

      console.log('[Kisan Mic] TrackProcessor microphone reader started');

      const pump = async () => {
        try {
          while (!stopped && reader) {
            const { value, done } = await reader.read();

            if (done || !value) {
              if (!stopped) startFallback();
              break;
            }

            try {
              const samples = new Float32Array(value.numberOfFrames);

              value.copyTo(samples, {
                planeIndex: 0,
                format: 'f32-planar',
              });

              if (!stopped) {
                onFrame(samples, value.sampleRate);
              }
            } finally {
              value.close();
            }
          }
        } catch (error) {
          if (!stopped) {
            console.error(
              '[Kisan Mic] TrackProcessor failed; switching to fallback:',
              error
            );
            startFallback();
          }
        }
      };

      void pump();
    } catch (error) {
      console.error(
        '[Kisan Mic] TrackProcessor initialization failed:',
        error
      );
      startFallback();
    }
  } else {
    console.log('[Kisan Mic] Using AudioContext fallback');
    startFallback();
  }

  return result;
}
