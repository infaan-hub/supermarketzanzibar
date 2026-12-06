// Flat series colours for per-supermarket dashboard charts. The palette keeps
// adjacent stores distinguishable on the dark dashboard surface without
// gradients or translucent washes.

export const DASHBOARD_STORE_COLORS = [
  "#4CAF50",
  "#42A5F5",
  "#FFB74D",
  "#BA68C8",
  "#4DD0E1",
  "#E57373",
  "#AED581",
  "#FFD54F",
  "#90A4AE",
  "#F06292",
] as const;

export function dashboardStoreColor(index: number): string {
  return DASHBOARD_STORE_COLORS[
    Math.abs(index) % DASHBOARD_STORE_COLORS.length
  ];
}
