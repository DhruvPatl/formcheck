/** Spoken rep counts and cues, so you don't have to look at the phone mid-set. */
export class Voice {
  enabled = true;

  /** iOS only allows speech after a user tap: call this from a click handler. */
  unlock() {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }

  say(text: string) {
    if (!this.enabled || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel(); // never queue up stale cues
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.1;
    speechSynthesis.speak(u);
  }
}
