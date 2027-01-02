/**
 * Takes the README screenshots from the app running on this machine: `npm run screenshots`.
 * Not a test. It books two seats, so it only ever opens a local address.
 */
import { chromium, devices, type Page } from '@playwright/test';

const BASE_URL = process.env['SCREENSHOT_URL'] ?? 'http://localhost:5173';
const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
const EVENT = 'Monsoon Beats Festival';

if (!['localhost', '127.0.0.1'].includes(new URL(BASE_URL).hostname)) {
  throw new Error('SCREENSHOT_URL must be a local address');
}

async function shot(page: Page, name: string): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: `${OUT}${name}.png`, animations: 'disabled' });
  process.stdout.write(`docs/screenshots/${name}.png\n`);
}

const browser = await chromium.launch();
const open = async () => {
  const context = await browser.newContext({
    ...devices['Pixel 7'],
    viewport: { width: 360, height: 780 },
    deviceScaleFactor: 1,
    baseURL: BASE_URL,
  });
  return context.newPage();
};

try {
  const customer = await open();
  await customer.goto('/login');
  await customer.getByRole('button', { name: 'Continue as demo customer' }).click();
  await customer.getByRole('link', { name: 'My bookings' }).waitFor();

  await customer.goto('/');
  await customer.getByRole('link', { name: EVENT }).waitFor();
  await shot(customer, 'events');

  await customer.getByRole('link', { name: EVENT }).click();
  await customer.getByRole('heading', { name: 'Shows' }).waitFor();
  await shot(customer, 'event');

  await customer.getByRole('link', { name: 'View seats' }).first().click();
  const free = customer.getByRole('button', { name: /, available$/ });
  // Two seats in the middle of the front row, where the map starts. A picked seat is no longer
  // "available", so the same position is then its neighbour.
  await free.nth(9).click();
  await free.nth(9).click();
  await customer.getByRole('button', { name: 'Hold 2 seats' }).waitFor();
  await customer.getByRole('region', { name: 'Seat map, scrollable' }).scrollIntoViewIfNeeded();
  await shot(customer, 'seat-map');

  await customer.getByRole('button', { name: 'Hold 2 seats' }).click();
  await customer.getByRole('button', { name: 'Proceed to payment' }).click();
  await customer.getByRole('button', { name: /^Pay ₹/ }).waitFor();
  await shot(customer, 'checkout');

  await customer.getByRole('button', { name: /^Pay ₹/ }).click();
  await customer.getByRole('button', { name: /\(demo\)$/ }).click();
  await customer.getByRole('link', { name: 'View tickets' }).click();
  await customer
    .getByRole('img', { name: /^QR code/ })
    .first()
    .waitFor();
  // The "Signed in" toast is long gone by now.
  await shot(customer, 'ticket');

  await customer.goto('/bookings');
  await customer.getByRole('link', { name: 'View tickets' }).first().waitFor();
  await shot(customer, 'bookings');

  const organizer = await open();
  await organizer.goto('/login');
  await organizer.getByLabel('Email').fill('organizer@example.com');
  await organizer.getByLabel('Password').fill('demo-password-123');
  await organizer.getByRole('button', { name: 'Sign in', exact: true }).click();
  await organizer.getByRole('link', { name: 'Dashboard' }).click();
  await organizer.getByRole('link', { name: new RegExp(EVENT) }).click();
  await organizer.getByRole('link', { name: 'Sales' }).first().click();
  await organizer.getByRole('table').waitFor();
  // Let the "Signed in" toast leave the picture.
  await organizer.getByText('Signed in').waitFor({ state: 'hidden' });
  await shot(organizer, 'sales');

  await organizer.goBack();
  await organizer.getByRole('link', { name: 'Check in' }).first().click();
  await organizer.getByRole('button', { name: 'Start camera' }).waitFor();
  await shot(organizer, 'check-in');
} finally {
  await browser.close();
}
