// StudyDesk#412 — the weights-by-kind form's fields (KindWeights.jsx).

/** The form's fields: the system's kinds, plus any the course already weighs
 *  that this system doesn't offer, so saving cannot drop them (StudyDesk#442). */
export const draftFrom = (weights, kindIds) => Object.fromEntries(
  [...new Set([...kindIds, ...Object.keys(weights || {})])].map((k) => [k, weights?.[k] != null ? String(weights[k]) : '']),
);
