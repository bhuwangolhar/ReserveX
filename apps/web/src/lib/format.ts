const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

// Shows happen in India, so every visitor sees venue time, whatever their device says.
const showTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function formatPaise(paise: number): string {
  return rupees.format(paise / 100);
}

export function formatShowTime(iso: string): string {
  return `${showTime.format(new Date(iso))} IST`;
}
