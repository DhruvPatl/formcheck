# FormCheck

Real-time rep counting and form feedback for **squat, bench press, Romanian deadlift, push-ups, pull-ups and dips**, from your phone's camera. Prop the phone up side-on, lift, and it counts your reps out loud, beeps when a rep doesn't count, then gives you a set summary: what you did well, what to fix and why.

Everything runs in the browser on the phone (MediaPipe Pose on WebAssembly/WebGL). No video is uploaded anywhere.

## Using it

**Live:** pick the lift, tap *Start live set*, set the phone down side-on to you, lift. Tap *End set* for the summary.
**From a clip:** film the set with the normal camera app, then *Analyze a video*. It's more accurate (full frame rate, no motion blur from a busy phone) and good for reviewing old sets.

Filming tips (these matter more than anything else). For push-ups, put the phone on the floor side-on:
- **Side-on.** A single camera can only judge depth, hinge and bar path from the side.
- **Whole body in frame**, feet included, phone roughly at hip height (bench height for bench), 2–3 m away.
- Start each set **standing tall** (or **locked out** for bench). The rep counter only arms once it sees you at the top, so unracking and walking out aren't counted.
- **Sound** is *Count only* by default. *Count + coaching* adds a short cue, but only when the same major fault happens twice in a row, only while you're paused at the top, and once per fault per set.
- Turn on *Record annotated clip* to save the video with the skeleton, bar path and rep calls drawn on. Good for sharing.

## What it checks

| Lift | Checks |
|---|---|
| **Squat** | Depth (hip vs. knee, flags half reps), hips shooting up out of the hole, forward lean, heels lifting, bar (≈ shoulders) over midfoot, lockout, descent speed |
| **Bench** | Range of motion (bar to chest vs. your own lockout height), touch point (too high / too low), glutes off the bench, lockout, where the bar finishes, lowering speed |
| **RDL** | Hinge depth, knees bending too much (squatting it), hips travelling back, bar drifting from the legs, lockout / leaning back, lowering tempo |
| **Push-up** | Depth (shoulder drop vs. your own top position, flags half reps), hips sagging or piking, head dropping, hands under shoulders, lockout, lowering speed |
| **Pull-up** | Chin over the bar (hands mark the bar's height), full dead hang between reps, kipping/swinging, lowering speed. Jumping up to the bar isn't counted |
| **Dip** | Depth (upper arm to parallel, flags half reps), lockout, swinging, lowering speed |

Each set also reports rep speed loss: if your last rep is much slower than your first, you were close to failure.

**What it can't see:** knee cave, elbow flare, uneven pressing and spine rounding need a front view or better depth sensing than a phone gives. The summary says so; check those by eye.

## Running it

```bash
npm install
npm test          # analyzer unit tests (synthetic lifters)
npm run dev       # http://localhost:5173 on your laptop
```

### On your phone (same Wi-Fi)

Phones only give camera access over HTTPS:

```bash
npm run dev:phone
```

Open `https://<your-computer's-LAN-IP>:5173` on the phone (Vite prints it), accept the self-signed certificate warning, and allow the camera.

### In the gym (no laptop needed)

The app is a static site, so it's hosted on **GitHub Pages**: every push to `main` runs the tests, builds, and publishes it (`.github/workflows/deploy.yml`). Your phone just opens the https URL.

1. Open the Pages URL on your phone **once with signal**. The home screen shows *Downloading for offline use…*, then **✓ Ready offline** (about 25 MB: the MediaPipe runtime plus the pose model).
2. Share → **Add to Home Screen**. It opens full-screen like an app.
3. At the gym it works with no signal: a service worker (`public/sw.js`) serves the app, the runtime and the model from the phone's cache. History is stored on the phone.

Switching the tracking model downloads that model too, so do it with signal. App updates arrive the next time you open it online.

## How it works

```
camera / video ─► MediaPipe Pose Landmarker (33 keypoints, GPU→CPU fallback)
               ─► BodyTracker: One Euro filter per joint, pick the side facing the camera
               ─► RepTracker: hysteresis state machine on one angle per lift
                    unarmed ─(at top)─► top ─(descends)─► moving ─(back up)─► settle ─► rep
               ─► Analyzer.evaluate(rep): lift-specific checks on the rep's frames
               ─► Coach (decides what's worth hearing) + overlay, then summarize() → strengths / fixes ranked by severity × frequency
```

- `src/pose/`: landmark smoothing, side selection, geometry helpers
- `src/analysis/`: rep segmentation, the analyzers, set summary. Pure TypeScript, no DOM, fully unit-tested
- `src/app/` + `src/main.ts`: camera/video loop, canvas overlay, speech, recording, history (localStorage)
- `tests/synth.ts`: synthetic lifters built with forward kinematics (good reps plus specific faults such as half reps, heel lift, hips shooting up, squatting the RDL, butt off the bench, sagging push-ups, kipping pull-ups) so every check has a test

Thresholds live at the top of each check in `src/analysis/{squat,bench,rdl,pushup,pullup,dip}.ts`. Tune them against your own footage.

## Roadmap ideas

- Tune thresholds on real footage (record a few sets of each lift, including deliberately bad reps)
- Front-view mode for knee cave / uneven lockout
- Per-lifter calibration (limb ratios change what "normal" torso lean looks like)
- Progress charts from saved history; export to a training log
- Optional AI coach: send the set's numbers (not the video) to an LLM for a written breakdown
