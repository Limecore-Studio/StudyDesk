// v1.23 (StudyDesk#329) — the optional timer tick, mounted once at app level.
// Everything else is in lib/timerTick.js, loaded only when the setting is on.
// Key and event are lib/tickPrefs.js's, inlined to keep this out of startup.
import { useEffect } from "react";

export function useTimerTick() {
  useEffect(() => {
    let stop = null;
    let gen = 0;
    const apply = () => {
      const mine = ++gen;
      stop?.(); stop = null;
      let on = false;
      try { on = localStorage.getItem("studydesk-timer-tick") === "1"; } catch { /* off */ }
      if (!on) return;
      // A failed load (offline, stale cache) just means no tick.
      import("../lib/timerTick.js").then((m) => { if (mine === gen) stop = m.startTimerTick(); }, () => {});
    };
    apply();
    window.addEventListener("studydesk:timer-tick-change", apply);
    return () => { gen++; window.removeEventListener("studydesk:timer-tick-change", apply); stop?.(); };
  }, []);
}
