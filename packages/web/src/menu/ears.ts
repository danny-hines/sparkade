// The microphone, for one recording at a time, and how loud it is right now.
import { getUserMediaForDevice } from '../media';

/** Quieter than this all the way through is a dead microphone, not a voice
 * (samples run from -1 to 1). */
const SILENCE = 0.012;

export class Ears {
  /** Each opening is its own: one that was dropped while it waited for the
   * device closes itself. */
  private current: {
    stream: MediaStream;
    recorder: MediaRecorder;
    pieces: Blob[];
    audio: AudioContext;
    analyser: AnalyserNode;
    samples: Uint8Array<ArrayBuffer>;
    loudest: number;
  } | null = null;
  private opening = 0;
  private smooth = 0;

  constructor(private readonly deviceId: () => string | undefined) {}

  async open(): Promise<void> {
    this.drop();
    const mine = ++this.opening;
    const stream = await getUserMediaForDevice('audio', this.deviceId());
    if (mine !== this.opening) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error('The microphone is not needed any more');
    }
    try {
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm'].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
      const pieces: Blob[] = [];
      recorder.ondataavailable = (event) => pieces.push(event.data);
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 512;
      audio.createMediaStreamSource(stream).connect(analyser);
      recorder.start();
      this.current = {
        stream,
        recorder,
        pieces,
        audio,
        analyser,
        samples: new Uint8Array(analyser.fftSize),
        loudest: 0,
      };
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      throw error;
    }
  }

  /** How loud it is, 0 to 1. Asked once a frame. */
  level(): number {
    const ear = this.current;
    if (!ear) return (this.smooth = 0);
    ear.analyser.getByteTimeDomainData(ear.samples);
    let peak = 0;
    for (const sample of ear.samples) peak = Math.max(peak, Math.abs(sample - 128) / 128);
    ear.loudest = Math.max(ear.loudest, peak);
    // Speech is mostly quiet peaks: lift them, rise at once and fall slowly.
    const now = Math.min(1, Math.sqrt(peak) * 1.15);
    this.smooth = now > this.smooth ? now : this.smooth + (now - this.smooth) * 0.18;
    return this.smooth;
  }

  async close(): Promise<Blob | null> {
    const ear = this.current;
    this.current = null;
    if (!ear) return null;
    const stopped = new Promise<void>((resolve) => {
      if (ear.recorder.state === 'inactive') return resolve();
      ear.recorder.onstop = () => resolve();
      ear.recorder.stop();
    });
    await stopped;
    this.letGo(ear);
    const sound = new Blob(ear.pieces, { type: 'audio/webm' });
    return sound.size > 0 && ear.loudest >= SILENCE ? sound : null;
  }

  drop(): void {
    this.opening++;
    const ear = this.current;
    this.current = null;
    if (!ear) return;
    if (ear.recorder.state !== 'inactive') ear.recorder.stop();
    this.letGo(ear);
  }

  private letGo(ear: NonNullable<Ears['current']>): void {
    ear.stream.getTracks().forEach((track) => track.stop());
    void ear.audio.close().catch(() => {});
  }
}
