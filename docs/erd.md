# Data model

```mermaid
erDiagram
  users ||--o{ events : organizes
  users ||--o{ refresh_tokens : "signs in with"
  venues ||--o{ sections : has
  venues ||--o{ seats : has
  sections ||--o{ seats : contains
  events ||--o{ shows : "scheduled as"
  venues ||--o{ shows : hosts
  shows ||--o{ price_tiers : prices
  sections ||--o{ price_tiers : "priced by"
  shows ||--o{ show_seats : "inventory of"
  seats ||--o{ show_seats : "sold as"
  users ||--o{ seat_holds : makes
  shows ||--o{ seat_holds : "held for"
  seat_holds |o--o{ show_seats : reserves
  seat_holds ||--o| bookings : becomes
  users ||--o{ bookings : places
  shows ||--o{ bookings : "booked for"
  bookings ||--|{ booking_seats : lists
  show_seats ||--o{ booking_seats : "bought as"
  bookings |o--o{ show_seats : owns
  bookings ||--o{ payments : "paid by"
  payments ||--o| refunds : "refunded by"
  bookings ||--o{ tickets : issues
  show_seats ||--o{ tickets : admits
  users |o--o{ tickets : "checks in"
  users ||--o{ idempotency_keys : sends

  users {
    uuid id PK
    citext email UK
    text password_hash
    text full_name
    text phone "nullable"
    text role "customer, organizer, admin"
  }
  refresh_tokens {
    uuid id PK
    uuid user_id FK
    uuid family_id "one sign-in"
    text token_hash UK "SHA-256"
    timestamptz expires_at
    timestamptz revoked_at
  }
  venues {
    uuid id PK
    text name
    text city
    text address
    jsonb layout "generator config"
  }
  sections {
    uuid id PK
    uuid venue_id FK
    text name
    int row_count
    int seats_per_row
    int position
  }
  seats {
    uuid id PK
    uuid venue_id FK
    uuid section_id FK
    text row_label
    int seat_number
    int x
    int y
  }
  events {
    uuid id PK
    uuid organizer_id FK
    text title
    text description
    text category
    text city
    text poster_url "nullable"
    text status "draft, published, cancelled"
  }
  shows {
    uuid id PK
    uuid event_id FK
    uuid venue_id FK
    timestamptz starts_at
    timestamptz ends_at
    text status "scheduled, on_sale, sold_out, cancelled, completed"
    timestamptz sales_open_at
  }
  price_tiers {
    uuid id PK
    uuid show_id FK
    uuid section_id FK
    int price_paise
  }
  show_seats {
    uuid show_id PK, FK
    uuid seat_id PK, FK
    text status "available, held, booked, blocked"
    uuid hold_id FK "nullable"
    uuid booking_id FK "nullable"
    timestamptz held_until
    int price_paise
  }
  seat_holds {
    uuid id PK
    uuid user_id FK
    uuid show_id FK
    text status "active, converted, released, expired"
    timestamptz expires_at
  }
  bookings {
    uuid id PK
    uuid user_id FK
    uuid show_id FK
    uuid hold_id FK, UK
    text status "pending_payment, confirmed, cancelled, expired, failed, refunded"
    int total_paise
    timestamptz grace_until
    timestamptz confirmed_at
    timestamptz cancelled_at
    timestamptz ticket_email_sent_at
  }
  booking_seats {
    uuid booking_id PK, FK
    uuid seat_id PK, FK
    uuid show_id FK
    int price_paise "price paid"
  }
  payments {
    uuid id PK
    uuid booking_id FK
    text provider "razorpay, fake"
    text provider_order_id UK "unique among first payments"
    text provider_payment_id UK "nullable"
    int amount_paise
    text status "created, captured, failed, refunded"
    text failure_reason "nullable"
    boolean is_duplicate
  }
  refunds {
    uuid id PK
    uuid payment_id FK, UK
    int amount_paise
    text status "pending, processed, failed"
    text provider_refund_id UK "nullable"
    text reason
  }
  payment_events {
    uuid id PK
    text provider
    text provider_event_id UK "webhook dedupe"
    text type
    jsonb payload "ids and amount only"
    timestamptz processed_at
  }
  tickets {
    uuid id PK
    uuid booking_id FK
    uuid show_id FK
    uuid seat_id FK
    text status "valid, used, void"
    text qr_token UK
    timestamptz used_at
    uuid checked_in_by FK "nullable"
  }
  idempotency_keys {
    uuid user_id PK, FK
    text key PK
    text method
    text path
    text request_hash
    text status "in_progress, completed"
    int response_status
    jsonb response_body
    timestamptz expires_at
  }
  app_metadata {
    text key PK
    text value
  }
```

Most tables also have `created_at`, and several `updated_at`; they are left out above.

## Rules the database enforces

- One inventory row per (show, seat): the primary key of `show_seats`.
- A `held` seat has a `hold_id` and `held_until`; a `booked` seat has a `booking_id`.
- A seat cannot name a section of another venue (composite foreign key).
- Prices are positive integer paise. `show_seats.price_paise` is fixed when the show's inventory is created.
- Available seats of a show are found through a partial index.
- One active hold per user per show, and one booking per hold.
- At most one open order per booking, and one payment row per provider payment id.
- One refund per payment.
- At most one ticket that is not void per seat of a show.
- A booking's seats and tickets belong to the booking's show (composite foreign keys).
