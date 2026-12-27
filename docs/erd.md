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
    uuid hold_id "FK from Step 15"
    uuid booking_id "FK from Step 18"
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
```

## Rules the database enforces

- One inventory row per (show, seat): the primary key of `show_seats`.
- A `held` seat has a `hold_id` and `held_until`; a `booked` seat has a `booking_id`.
- A seat cannot name a section of another venue (composite foreign key).
- Prices are positive integer paise. `show_seats.price_paise` is fixed when the show's inventory is created.
- Available seats of a show are found through a partial index.
