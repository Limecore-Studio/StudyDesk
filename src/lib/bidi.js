// Unicode isolate (FSI … PDI). A bare "2026–27" in an RTL line is laid out
// as "27–2026": the en dash splits the digits into two runs. Isolating the
// text keeps its own order. Works where <bdi> can't go: <option>, SVG
// <text>, toasts and aria labels.
export const iso = (s) => `⁨${s}⁩`;
