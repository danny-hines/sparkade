// The camera behind the machine's screen. The picture itself is a <video>
// under the canvas: drawing a video into a canvas every frame is slow on a Pi.
import { MAX_PHOTO_DIM } from '@sparkade/shared';
import { getUserMediaForDevice } from '../media';
import type { Photo } from './making';

const FACE_PX = 128;

export class Eye {
  /** Whether there is a camera to ask about. Until the browser says there is
   * none, there may be one. */
  exists = true;
  private stream: MediaStream | null = null;
  private opening = 0;

  constructor(
    private readonly deviceId: () => string | undefined,
    private readonly video: () => HTMLVideoElement | null,
  ) {
    void this.count();
  }

  private async count(): Promise<void> {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      this.exists = devices.some((device) => device.kind === 'videoinput');
    } catch {
      this.exists = !!navigator.mediaDevices;
    }
  }

  /** Resolves when there is a picture to see. */
  async open(): Promise<void> {
    this.close();
    const mine = ++this.opening;
    const stream = await getUserMediaForDevice('video', this.deviceId(), {
      width: { ideal: 1280 },
      height: { ideal: 720 },
    });
    const video = this.video();
    if (mine !== this.opening || !video) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error('The camera is not needed any more');
    }
    this.stream = stream;
    video.srcObject = stream;
    await video.play();
  }

  /** The middle square of the picture, as the server crops its face from. */
  async snap(): Promise<Photo | null> {
    const video = this.video();
    if (!video || video.videoWidth === 0) return null;
    const side = Math.min(video.videoWidth, video.videoHeight);
    const square = (size: number, mirrored: boolean) => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      if (mirrored) {
        ctx.translate(size, 0);
        ctx.scale(-1, 1);
      }
      const x = (video.videoWidth - side) / 2;
      const y = (video.videoHeight - side) / 2;
      ctx.drawImage(video, x, y, side, side, 0, 0, size, size);
      return canvas;
    };
    const picture = square(Math.min(MAX_PHOTO_DIM, side), false);
    // As in a mirror, like what the player just looked at.
    const face = square(FACE_PX, true);
    const blob = await new Promise<Blob | null>((resolve) =>
      picture.toBlob(resolve, 'image/jpeg', 0.85),
    );
    return blob && { blob, face };
  }

  close(): void {
    this.opening++;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    const video = this.video();
    if (video) video.srcObject = null;
  }
}
