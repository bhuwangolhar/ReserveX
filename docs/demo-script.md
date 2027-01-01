# Demo video (under 3 minutes)

## Set up before recording

1. Record with [OBS Studio](https://obsproject.com/) at 1920×1080, with your microphone.
2. **Browser A:** <https://reservex.bhuvangolhar.space>, signed in with **Continue as demo customer**.
3. **Browser B** (a private window): register a second customer. The same account cannot show a conflict with itself.
4. **Phone:** sign in as `organizer@example.com`, open **Dashboard**, the Monsoon Beats Festival, its first show, **Check in**, then **Start camera**. Mirror or film the phone screen.
5. Both browsers on the seat map of that first show, side by side.
6. **Terminal:** for parts 4 and 5 the app runs on your machine. In `.env` set `PAYMENT_PROVIDER=fake` and `FAKE_GATEWAY_SECRET=local-demo-secret-only`, then `docker compose up --build -d` and `npm run db:seed`.
7. Open the README at **Measured results** in another tab.

Do one full rehearsal first. Never show `.env`, a dashboard with keys or your admin password.

## Script

| Time      | Do                                                                                            | Say                                                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:15 | Show the event list.                                                                          | "ReserveX is a ticket booking app. The hard part is that many people want the same seat, and payments can arrive twice or late."            |
| 0:15–0:45 | Select the same two seats in A and B. Press **Hold 2 seats** in A. Wait for the message in B. | "One transaction claims the seats with row locks and SKIP LOCKED. The other buyer is told at once and nobody waits in a queue."             |
| 0:45–1:20 | In A, **Proceed to payment**, pay with UPI `success@razorpay`, **View tickets**.              | "Razorpay test mode. The server works out the price, checks the signature, and issues one signed QR ticket per seat."                       |
| 1:20–1:45 | Scan one QR with the phone. Scan it again.                                                    | "The first scan admits. The second says already used, because it is a single conditional update."                                           |
| 1:45–2:25 | Run `npm run demo:webhook`.                                                                   | "Payment providers repeat webhooks. Here the same payment arrives three times, and there is still one confirmed booking and one ticket."    |
| 2:25–2:55 | Run `npm run check:invariants`, then show the table under Measured results.                   | "These SQL checks show no seat sold twice. The table shows the load test before and after tuning." Read one pair of numbers from the table. |

Keep it under 3:00. Upload to YouTube as **Unlisted**, with the title `ReserveX: ticket booking demo`.
