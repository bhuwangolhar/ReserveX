import { expect, test } from '@playwright/test';

const EVENT = 'Monsoon Beats Festival';

test('browse, hold, pay with the fake gateway and get the ticket', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continue as demo customer' }).click();
  await expect(page.getByRole('link', { name: 'My bookings' })).toBeVisible();

  // Browse
  await page.getByRole('searchbox', { name: 'Search' }).fill(EVENT);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('link', { name: EVENT }).click();
  await page.getByRole('link', { name: 'View seats' }).first().click();

  // Hold
  const seat = page.getByRole('button', { name: /, available$/ }).first();
  const seatName = (await seat.getAttribute('aria-label'))!.split(',')[0]!;
  await seat.click();
  await page.getByRole('button', { name: 'Hold 1 seat' }).click();
  await page.getByRole('button', { name: 'Proceed to payment' }).click();

  // Pay
  await page.getByRole('button', { name: /^Pay ₹/ }).click();
  await page.getByRole('button', { name: /\(demo\)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Booking confirmed' })).toBeVisible();

  // Ticket
  await page.getByRole('link', { name: 'View tickets' }).click();
  await expect(page.getByRole('img', { name: `QR code for seat ${seatName}` })).toBeVisible();
});
