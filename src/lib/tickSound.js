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

// **Loudness (StudyDesk#340).** The 1.23.0 rc tick was a 20 ms burst of
// noise through a narrow band-pass (Q 6) at gain 0.12. Rendered offline in the
// S24's WebView that peaked at -32 dBFS with an RMS of -47 dBFS: the code ran,
// the AudioContext was running, and the phone speaker still made nothing a
// person could hear. The tick is now a short decaying tone (a wood-block
// "tock") with a small noise transient on top, peaking near -8 dBFS at the
// default volume. That is still quiet once the media volume scales it, but it
// is a sound rather than a rounding error. tickSound.test.js builds it on a
// recording fake context and fails if the peak drops back below -20 dBFS.

let ctx = null;
let alt = false;

/** Default peak gain of one tick, before the media volume. */
export const TICK_GAIN = 0.4;

/**
 * Build one tick into `c`'s graph, starting at `when`. Exported for the test,
 * which renders it in an OfflineAudioContext and measures it.
 */
export function scheduleTick(c, when, { high = true, volume = TICK_GAIN } = {}) {
  // The tone: a sine that jumps in and decays over ~45 ms. Phone speakers are
  // loudest between 1 and 4 kHz, so both pitches sit there.
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = high ? 2000 : 1500;
  const env = c.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(volume, when + 0.002);
  env.gain.exponentialRampToValueAtTime(0.0005, when + 0.045);
  osc.connect(env); env.connect(c.destination);
  osc.start(when);
  osc.stop(when + 0.05);

  // The click: 4 ms of noise at a quarter of the tone's level, so the attack
  // sounds like a mechanism rather than a beep.
  const len = Math.max(1, Math.floor(c.sampleRate * 0.004));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = c.createBufferSource();
  src.buffer = buf;
  const clickGain = c.createGain();
  clickGain.gain.value = volume * 0.25;
  src.connect(clickGain); clickGain.connect(c.destination);
  src.start(when);
}

/** One tick. Alternates two pitches (tick / tock). */
export function playTick(volume = TICK_GAIN) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx || ctx.state === 'closed') ctx = new AC();
    const c = ctx;
    const high = alt = !alt;
    const go = () => { try { scheduleTick(c, c.currentTime + 0.005, { high, volume }); } catch { /* closed meanwhile */ } };
    // A context created outside a gesture can start suspended. Schedule after
    // resume() settles, not before: a tick queued on a suspended clock plays
    // late or not at all.
    if (c.state === 'suspended') c.resume().then(go, () => {});
    else go();
  } catch { /* no audio: the tick is decoration, never an error */ }
}

/** Release the audio device when ticking stops, so nothing stays open. */
export function stopTicks() {
  const c = ctx;
  ctx = null;
  alt = false;
  if (c) { try { void c.close(); } catch { /* already closed */ } }
}
