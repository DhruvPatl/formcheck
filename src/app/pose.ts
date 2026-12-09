import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

export type ModelSize = 'lite' | 'full' | 'heavy';

export const modelUrl = (m: ModelSize) =>
  `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${m}/float16/latest/pose_landmarker_${m}.task`;

/** Loads MediaPipe Pose Landmarker, preferring the GPU and falling back to CPU. */
export async function loadPose(size: ModelSize): Promise<{ landmarker: PoseLandmarker; delegate: 'GPU' | 'CPU' }> {
  const fileset = await FilesetResolver.forVisionTasks(`${import.meta.env.BASE_URL}mediapipe/wasm`);
  for (const delegate of ['GPU', 'CPU'] as const) {
    try {
      const landmarker = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelUrl(size), delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      return { landmarker, delegate };
    } catch (e) {
      if (delegate === 'CPU') throw e;
      console.warn('GPU delegate failed, falling back to CPU', e);
    }
  }
  throw new Error('unreachable');
}

/** MediaPipe's VIDEO mode needs strictly increasing timestamps across the whole session. */
let lastTs = 0;
export const nextTimestamp = () => (lastTs = Math.max(lastTs + 1, performance.now()));
