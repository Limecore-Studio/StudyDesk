# Asset licences

Media that ships in the app and is not code. F-Droid's metadata asks for the
licence of every asset; this is where the answer lives.

| Asset | Where | Source | Licence |
|---|---|---|---|
| Timer tick (v1.23, #329) | `src/lib/tickSound.js` | Self-made: synthesised at runtime with Web Audio (band-passed noise burst). No audio file exists. | MIT, as the rest of the source (`LICENSE`) |
| Background timer tick (v1.24, #332) | `android/app/src/main/java/com/StudyDesk/app/TimerTickService.java` | Self-made: the same tick rendered to PCM in Java (decaying sine and a short noise click). No audio file exists. | MIT, as the rest of the source (`LICENSE`) |
| Phase-end beep | `src/features/timer/TimerView.jsx` (`fireCompletionAlert`) | Self-made: Web Audio sine tones. No audio file exists. | MIT, as above |
