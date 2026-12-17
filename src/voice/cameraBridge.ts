/**
 * Bridge between the Kisan voice assistant and the plant-scan page's live camera.
 *
 * ScanPage registers a controller while it is mounted; the voice assistant uses it to
 * open the camera and take a photo when the farmer asks ("Kisan, camera open cheyyi").
 */

export interface VoiceScanOutcome {
  ok: boolean;
  error?: string;
  isPlantClear?: boolean;
  crop?: string;
  problem?: string;
  cause?: string;
  severity?: string;
  organicTreatment?: string[];
  chemicalTreatment?: string[];
  prevention?: string[];
  clarification?: string;
}

export interface CameraController {
  /** Start the live camera preview (asks for camera permission the first time). */
  open: () => Promise<void>;
  /** Capture a photo from the live camera and analyze the plant. */
  capture: () => Promise<VoiceScanOutcome>;
  close: () => void;
  isOpen: () => boolean;
}

let controller: CameraController | null = null;
let waiters: Array<(controller: CameraController) => void> = [];

export function registerCameraController(next: CameraController): () => void {
  controller = next;
  const pending = waiters;
  waiters = [];
  pending.forEach((resolve) => resolve(next));
  return () => {
    if (controller === next) controller = null;
  };
}

/** Resolves with the controller once the scan page is on screen, or null after the timeout. */
export function waitForCameraController(timeoutMs: number): Promise<CameraController | null> {
  if (controller) return Promise.resolve(controller);
  return new Promise((resolve) => {
    const onReady = (ready: CameraController) => {
      window.clearTimeout(timer);
      resolve(ready);
    };
    const timer = window.setTimeout(() => {
      waiters = waiters.filter((waiter) => waiter !== onReady);
      resolve(null);
    }, timeoutMs);
    waiters.push(onReady);
  });
}
