// One per price tier, repeating if a venue has more. Full class names, so Tailwind sees them.
const TIER_COLORS = [
  { seat: 'fill-violet-600', swatch: 'bg-violet-600' },
  { seat: 'fill-sky-600', swatch: 'bg-sky-600' },
  { seat: 'fill-emerald-600', swatch: 'bg-emerald-600' },
  { seat: 'fill-amber-500', swatch: 'bg-amber-500' },
  { seat: 'fill-rose-600', swatch: 'bg-rose-600' },
] as const;

export const tierColor = (index: number) => TIER_COLORS[index % TIER_COLORS.length]!;
