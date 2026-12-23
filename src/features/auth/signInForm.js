// limecore#147 — the two form helpers the sign-in screens share.

/** Enough to catch a typo before the server is asked; the server decides. */
export const looksLikeEmail = (s) => /^\S+@\S+\.\S+$/.test(s);

/** After a refused submit: put the cursor in the first field that has a problem. */
export function focusProblem(form) {
  requestAnimationFrame(() => form?.querySelector('[aria-invalid=true]')?.focus());
}

/** A password sign-in refused because the address was never confirmed. */
export const isUnconfirmed = (err) => err?.code === 'email_not_confirmed' || /email not confirmed/i.test(err?.message ?? '');
