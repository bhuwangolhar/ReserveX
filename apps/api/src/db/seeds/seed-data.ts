import { DEMO_CUSTOMER_EMAIL } from '@reservex/shared';
import type { UserRole, VenueLayoutInput } from '@reservex/shared';

/** Public on purpose: visitors sign in with it. The admin password comes from the environment. */

export const DEMO_USERS: Record<UserRole, { email: string; fullName: string }> = {
  customer: { email: DEMO_CUSTOMER_EMAIL, fullName: 'Demo Customer' },
  organizer: { email: 'organizer@example.com', fullName: 'Demo Organizer' },
  admin: { email: 'admin@example.com', fullName: 'Demo Admin' },
};

/** Fixed ids make re-seeding update the same rows. */
const seedId = (group: 1 | 2 | 3, n: number) =>
  `${group}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export interface SeedVenue {
  id: string;
  name: string;
  city: string;
  address: string;
  layout: VenueLayoutInput;
  /** One price per section, in layout order. */
  prices: number[];
}

// Fictional venues. The first has exactly 1,000 seats, the size the load test needs.
export const SEED_VENUES: SeedVenue[] = [
  {
    id: seedId(1, 1),
    name: 'Indiranagar Arena',
    city: 'Bengaluru',
    address: '100 Feet Road, Indiranagar, Bengaluru',
    layout: {
      sections: [
        { name: 'Platinum', rows: 5, seatsPerRow: 20, aislesAfter: [5, 15] },
        { name: 'Gold', rows: 10, seatsPerRow: 30, aislesAfter: [8, 22] },
        { name: 'Silver', rows: 20, seatsPerRow: 30, aislesAfter: [8, 22] },
      ],
    },
    prices: [250_000, 150_000, 80_000],
  },
  {
    id: seedId(1, 2),
    name: 'Deccan Stage',
    city: 'Pune',
    address: 'FC Road, Shivajinagar, Pune',
    layout: {
      sections: [
        { name: 'Premium', rows: 4, seatsPerRow: 12, aislesAfter: [6] },
        { name: 'Standard', rows: 12, seatsPerRow: 16, aislesAfter: [4, 12] },
      ],
    },
    prices: [90_000, 50_000],
  },
  {
    id: seedId(1, 3),
    name: 'Banjara Black Box',
    city: 'Hyderabad',
    address: 'Road No. 12, Banjara Hills, Hyderabad',
    layout: {
      sections: [
        { name: 'Front', rows: 2, seatsPerRow: 10, aislesAfter: [5] },
        { name: 'Rear', rows: 8, seatsPerRow: 10, aislesAfter: [5] },
      ],
    },
    prices: [60_000, 35_000],
  },
];

const EVENTS = [
  [0, 'Monsoon Beats Festival', 'music', 'Indie bands from across the south on one stage.'],
  [0, 'Neon Nights Live', 'music', 'An evening of synth pop with a full light show.'],
  [0, 'Code and Chai Summit', 'conference', 'Talks on databases, APIs and shipping software.'],
  [0, 'Strikers Futsal Final', 'sports', 'The city league final, five a side.'],
  [1, 'Sitar Under Stars', 'music', 'A classical recital with tabla accompaniment.'],
  [1, 'The Last Local', 'theatre', 'A two-act play set on a late-night train.'],
  [1, 'Midsummer Mix-Up', 'theatre', 'A comedy of errors moved to a Pune wedding.'],
  [2, 'Open Mic Masala', 'comedy', 'Eight new comics, five minutes each.'],
  [2, 'Debug My Life', 'comedy', 'A solo hour about engineering jobs and relatives.'],
  [2, 'Biryani and Banter', 'comedy', 'Improvised comedy built on audience suggestions.'],
] as const;

export const SEED_EVENTS = EVENTS.map(([venueIndex, title, category, description], index) => ({
  id: seedId(2, index + 1),
  venue: SEED_VENUES[venueIndex]!,
  title,
  category,
  description,
}));

/** Two shows per event, on different days, so no venue is booked twice. */
export const SEED_SHOWS = SEED_EVENTS.flatMap((event, index) =>
  [0, 1].map((run) => ({
    id: seedId(3, index * 2 + run + 1),
    event,
    daysFromToday: 3 + index + run * 14,
  })),
);
