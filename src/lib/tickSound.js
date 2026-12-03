// v1.23 (StudyDesk#329) — an optional, quiet clock tick while a focus timer
// runs. In-app feedback, 2026-11-25: "Add clock sound when timer on".
//
// **The sound is synthesised here, not a file.** A tick is a 20 ms burst of
// band-passed noise; Web Audio makes one from nothing, so there is no binary
// asset to license, ship or keep under check:assets' budget. It is part of this
// source file and under the repo's MIT licence (recorded in
// docs/ASSET_LICENCES.md, which F-Droid's asset-licence question reads from).
//
// **When it ticks** is one pure rule, `shouldTick` (tickRule.js), so the cases the issue
// lists are testable without audio:
//   - only while a focus block is RUNNING: a pause, the end of the block or a
//     break is silence (readTimerSnapshot is null when paused or finished);
//   - only while the app is in the foreground. There is no foreground service
//     on Android (the timer's notification is an ordinary ongoing one), so a
//     backgrounded WebView could not keep time anyway; "keep ticking in the
//     background" is a follow-up (StudyDesk issue filed with #329), not here;
//   - on Android, not when the ringer is silent/vibrate or Do Not Disturb is
//     on, unless the user opted in to ticking in silent mode.
// Volume is the media volume: Web Audio plays on the media stream.

let ctx = null;
let alt = false;

/** One tick. Alternates two pitches (tick / tock), softly. */
export function playTick(volume = 0.12) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.02);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 4;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = alt ? 2600 : 3400;
    band.Q.value = 6;
    alt = !alt;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(band); band.connect(gain); gain.connect(ctx.destination);
    src.start(now);
  } catch { /* no audio: the tick is decoration, never an error */ }
}

/** Release the audio device when ticking stops, so nothing stays open. */
export function stopTicks() {
  const c = ctx;
  ctx = null;
  alt = false;
  if (c) { try { void c.close(); } catch { /* already closed */ } }
}
