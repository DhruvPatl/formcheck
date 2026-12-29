import type { Sound } from '../analysis/coach';

/** Plays what the Coach decides: spoken words, or a low tone for a missed rep. */
export class Voice {
  private audio: AudioContext | null = null;

  /** iOS only allows sound after a user tap: call this from a click handler. */
  unlock() {
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
    if ('AudioContext' in window) {
      this.audio ??= new AudioContext();
      this.audio.resume().catch(() => {});
    }
  }

  play(sounds: Sound[]) {
    if (!sounds.length) return;
    // Drop anything stale from the last rep, but let this rep's sounds queue up.
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    for (const s of sounds) {
      if (s.kind === 'miss') this.missTone();
      else this.say(s.text);
    }
  }

  private say(text: string) {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  }

  private missTone() {
    if (!this.audio) return;
    const t = this.audio.currentTime;
    const osc = this.audio.createOscillator();
    const gain = this.audio.createGain();
    osc.frequency.value = 220;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(gain).connect(this.audio.destination);
    osc.start(t);
    osc.stop(t + 0.32);
  }
}
