/** A datetime-local value read as venue time (IST), whatever the device's zone is. */
export const istToIso = (local: string): string => (local ? `${local}:00+05:30` : '');
