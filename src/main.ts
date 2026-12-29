import './style.css';
import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import { ANALYZERS, type ExerciseId } from './analysis';
import { Coach, type AudioMode } from './analysis/coach';
import { SetSession } from './analysis/session';
import { summaryText, type SetSummary } from './analysis/summary';
import type { RepReport } from './analysis/types';
import { drawFrame } from './app/draw';
import { clearHistory, loadHistory, saveSet } from './app/history';
import { setupOffline } from './app/offline';
import { loadPose, nextTimestamp, type ModelSize } from './app/pose';
import { CanvasRecorder } from './app/recorder';
import { Voice } from './app/voice';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- preferences ----------
interface Prefs { exercise: ExerciseId; audio: AudioMode; record: boolean; model: ModelSize; facing: 'environment' | 'user'; speed: number }
const PREFS_KEY = 'formcheck.prefs.v1';
const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
const prefs: Prefs = {
  exercise: 'squat', record: false, model: 'full', facing: 'environment', speed: 0.5,
  audio: saved.voice === false ? 'off' : 'count', // older versions had an on/off `voice` setting
  ...saved,
};
const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

// ---------- screens ----------
const screens = ['home', 'run', 'summary', 'history'] as const;
function show(name: (typeof screens)[number]) {
  for (const s of screens) $(s).hidden = s !== name;
  window.scrollTo(0, 0);
}
const status = (msg: string) => ($('status').textContent = msg);

// ---------- home ----------
function renderHome() {
  document.querySelectorAll<HTMLButtonElement>('.ex').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.ex === prefs.exercise)));
  $('setupList').innerHTML = ANALYZERS[prefs.exercise].setup.map((s) => `<li>${s}</li>`).join('');
  $<HTMLSelectElement>('audioOpt').value = prefs.audio;
  $<HTMLInputElement>('recordOpt').checked = prefs.record;
  $<HTMLInputElement>('recordOpt').disabled = !CanvasRecorder.supported();
  $<HTMLSelectElement>('modelOpt').value = prefs.model;
  $<HTMLSelectElement>('speedOpt').value = String(prefs.speed);
}

document.querySelectorAll<HTMLButtonElement>('.ex').forEach((b) =>
  b.addEventListener('click', () => {
    prefs.exercise = b.dataset.ex as ExerciseId;
    savePrefs();
    const offlineStatus = (msg: string) => ($('offline').textContent = msg);

renderHome();
setupOffline(prefs.model, offlineStatus);
  }),
);
$('audioOpt').addEventListener('change', (e) => { prefs.audio = (e.target as HTMLSelectElement).value as AudioMode; savePrefs(); });
$('recordOpt').addEventListener('change', (e) => { prefs.record = (e.target as HTMLInputElement).checked; savePrefs(); });
$('modelOpt').addEventListener('change', (e) => {
  prefs.model = (e.target as HTMLSelectElement).value as ModelSize;
  savePrefs();
  setupOffline(prefs.model, offlineStatus);
});
$('speedOpt').addEventListener('change', (e) => {
  prefs.speed = Number((e.target as HTMLSelectElement).value);
  video.playbackRate = prefs.speed;
  savePrefs();
});

// ---------- the run loop ----------
const video = $<HTMLVideoElement>('video');
const canvas = $<HTMLCanvasElement>('canvas');
const ctx = canvas.getContext('2d')!;
const voice = new Voice();
let coach = new Coach('off');
const recorder = new CanvasRecorder();

let pose: { landmarker: PoseLandmarker; size: ModelSize } | null = null;
let session: SetSession | null = null;
let mode: 'live' | 'file' = 'live';
let running = false;
let stream: MediaStream | null = null;
let lastRep: RepReport | null = null;
let lastMediaTime = -1;
let wakeLock: { release(): Promise<void> } | null = null;
let clip: Blob | null = null;
let currentSummary: SetSummary | null = null;

async function ensurePose() {
  if (pose?.size === prefs.model) return;
  pose?.landmarker.close();
  $('loading').textContent = 'Loading pose model…';
  const { landmarker } = await loadPose(prefs.model);
  pose = { landmarker, size: prefs.model };
}

async function startLive() {
  voice.unlock();
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    status('The camera only works over HTTPS. Open the https:// address (see README).');
    return;
  }
  show('run');
  $('flipBtn').hidden = false;
  $('speedWrap').hidden = true;
  try {
    await ensurePose();
    await openCamera();
    begin('live');
  } catch (e) {
    fail(e);
  }
}

async function openCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: prefs.facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
  });
  video.removeAttribute('src');
  video.srcObject = stream;
  await video.play();
}

async function startFile(file: File) {
  voice.unlock();
  show('run');
  $('flipBtn').hidden = true;
  $('speedWrap').hidden = false;
  try {
    await ensurePose();
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
    video.src = URL.createObjectURL(file);
    video.onended = () => endSet();
    await video.play();
    video.playbackRate = prefs.speed;
    begin('file');
  } catch (e) {
    fail(e);
  }
}

function fail(e: unknown) {
  console.error(e);
  running = false;
  show('home');
  const msg = e instanceof Error ? e.message : String(e);
  status(/Permission|NotAllowed/i.test(msg) ? 'Camera permission was denied. Allow camera access for this site and try again.' : `Couldn’t start: ${msg}`);
}

function begin(m: 'live' | 'file') {
  mode = m;
  session = new SetSession(ANALYZERS[prefs.exercise]);
  lastRep = null;
  lastMediaTime = -1;
  clip = null;
  sizeCanvas();
  $('loading').textContent = '';
  if (prefs.record && CanvasRecorder.supported()) recorder.start(canvas);
  navigator.wakeLock?.request('screen').then((l) => (wakeLock = l)).catch(() => {});
  running = true;
  coach = new Coach(m === 'live' ? prefs.audio : 'off'); // nothing to coach when replaying a clip
  schedule();
}

function sizeCanvas() {
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
  }
}

function schedule() {
  if (!running) return;
  if ('requestVideoFrameCallback' in video) {
    video.requestVideoFrameCallback((now, meta) => onFrame(now, meta.mediaTime));
  } else {
    requestAnimationFrame((now) => onFrame(now, (video as HTMLVideoElement).currentTime));
  }
}

function onFrame(now: number, mediaTime: number) {
  if (!running || !session || !pose) return;
  if (mode === 'file' && mediaTime === lastMediaTime) return schedule();
  lastMediaTime = mediaTime;
  sizeCanvas();

  const result = pose.landmarker.detectForVideo(video, nextTimestamp());
  const t = mode === 'file' ? mediaTime * 1000 : now;
  const frame = session.push(result.landmarks[0], t, canvas.width, canvas.height);
  if (session.reps.phase === 'top') voice.play(coach.onReady());
  if (frame.lockedOut) voice.play(coach.onLockout());
  if (frame.rep) onRep(frame.rep, frame.resting);

  const analyzer = session.analyzer;
  const full = session.reports.filter((r) => r.full).length;
  drawFrame(ctx, video, frame.body, analyzer, session.path, {
    exercise: analyzer.name,
    reps: full,
    half: session.reports.length - full,
    metrics: frame.body && !frame.warning ? analyzer.live(frame.body) : [],
    last: lastRep,
    warning: frame.warning,
    phase: session.reps.phase,
  });
  schedule();
}

function onRep(rep: RepReport, resting: boolean) {
  lastRep = rep;
  if (navigator.vibrate) navigator.vibrate(rep.full ? 40 : [60, 60, 60]);
  voice.play(coach.onRep(rep, resting));
}

async function endSet() {
  if (!running) return;
  running = false;
  video.onended = null;
  video.pause();
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  clip = await recorder.stop();
  const summary = session?.finish() ?? null;
  if (!summary) {
    show('home');
    status('No reps detected. Check the camera setup tips below: you need to be side-on with the listed joints in frame, and start each set standing (or locked out for bench).');
    return;
  }
  saveSet(summary);
  renderSummary(summary);
}

$('liveBtn').addEventListener('click', startLive);
$('fileInput').addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) startFile(file);
});
$('endBtn').addEventListener('click', endSet);
$('flipBtn').addEventListener('click', async () => {
  prefs.facing = prefs.facing === 'environment' ? 'user' : 'environment';
  savePrefs();
  try {
    await openCamera();
  } catch (e) {
    fail(e);
  }
});

// ---------- summary ----------
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function renderSummary(s: SetSummary) {
  currentSummary = s;
  const name = ANALYZERS[s.exercise].name;
  $('sumDate').textContent = new Date(s.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  $('clipBtn').hidden = !clip;
  const fatigue = s.slowdown !== null && s.slowdown > 0.25
    ? `<p class="muted">Your last rep was ${(s.slowdown * 100).toFixed(0)}% slower than your first${s.slowdown > 0.4 ? ': you were close to failure.' : '.'}</p>` : '';

  $('sumBody').innerHTML = `
    <h1 class="small">${name}</h1>
    <div class="stats">
      <div class="stat good"><b>${s.fullReps}</b><span>Full reps</span></div>
      <div class="stat ${s.halfReps.length ? 'bad' : ''}"><b>${s.halfReps.length}</b><span>Half reps</span></div>
      <div class="stat"><b>${s.avgScore}</b><span>Form score</span></div>
    </div>
    ${fatigue}
    ${s.fixes.length ? `<div class="card"><h2>Work on</h2>${s.fixes.map((f) => `
      <div class="fix ${f.severity}">
        <h3>${esc(f.bad)}</h3>
        ${(f.groups ?? [{ bad: f.bad, reps: f.reps }]).map((g) => `<div class="reps">${f.groups?.length > 1 ? `${esc(g.bad)}: ` : ''}rep${g.reps.length > 1 ? 's' : ''} ${g.reps.join(', ')} of ${s.reps}</div>`).join('')}
        <div class="reps">Cue: “${esc(f.cue)}”</div>
        <p>${esc(f.tip)}</p>
      </div>`).join('')}</div>` : ''}
    ${s.strengths.length ? `<div class="card"><h2>Doing well</h2><ul class="list">${s.strengths.map((x) => `<li><span class="mark">✓</span>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    <div class="card">
      <h2>Rep by rep</h2>
      <table class="reps">
        <thead><tr><th>#</th><th>Score</th><th>Down / up</th><th>Note</th></tr></thead>
        <tbody>${s.repReports.map((r) => `
          <tr><td>${r.index}</td><td>${r.score}</td><td>${r.eccentric.toFixed(1)}s / ${r.concentric.toFixed(1)}s</td>
          <td>${r.full ? '' : '<span class="tag half">half</span> '}${esc(r.cue ?? 'clean')}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
    <p class="muted">Measured from a single side-on camera. It can’t see knee cave, elbow flare or spine rounding; check those by eye.</p>`;
  show('summary');
}

$('summaryBack').addEventListener('click', () => { status(''); show('home'); });
$('newSetBtn').addEventListener('click', () => (mode === 'live' ? startLive() : $('fileInput').click()));
$('copyBtn').addEventListener('click', async () => {
  if (!currentSummary) return;
  await navigator.clipboard.writeText(summaryText(currentSummary, ANALYZERS[currentSummary.exercise].name)).catch(() => {});
  $('copyBtn').textContent = 'Copied';
  setTimeout(() => ($('copyBtn').textContent = 'Copy summary'), 1500);
});
$('clipBtn').addEventListener('click', async () => {
  if (!clip) return;
  const ext = clip.type.includes('mp4') ? 'mp4' : 'webm';
  const file = new File([clip], `formcheck-${Date.now()}.${ext}`, { type: clip.type });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch(() => {});
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
  }
});

// ---------- history ----------
function renderHistory() {
  const items = loadHistory();
  $('historyList').innerHTML = items.length
    ? items.map((s, i) => `
      <button class="hist" data-i="${i}">
        <div><b>${ANALYZERS[s.exercise].name}</b> · ${s.fullReps} reps${s.halfReps.length ? ` + ${s.halfReps.length} half` : ''}
          <div class="muted">${new Date(s.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${s.fixes[0] ? ` · ${esc(s.fixes[0].bad)}` : ''}</div></div>
        <span class="score">${s.avgScore}</span>
      </button>`).join('')
    : '<p class="muted">No sets yet.</p>';
  $('historyList').querySelectorAll<HTMLButtonElement>('.hist').forEach((b) =>
    b.addEventListener('click', () => {
      clip = null;
      renderSummary(items[Number(b.dataset.i)]);
    }),
  );
  show('history');
}
$('historyBtn').addEventListener('click', renderHistory);
$('historyBack').addEventListener('click', () => show('home'));
$('clearHistory').addEventListener('click', () => {
  if (confirm('Delete all saved sets?')) {
    clearHistory();
    renderHistory();
  }
});

const offlineStatus = (msg: string) => ($('offline').textContent = msg);

renderHome();
setupOffline(prefs.model, offlineStatus);
