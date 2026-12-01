// Top-level await on a build-time constant: in every build except ui-sh the branch is dropped, so the
// shadcn primitives (and their class helpers) add nothing to the other designs' bundles.
export const shUi=import.meta.env.VITE_UI_DESIGN==='sh'?await import('./ui'):null;
