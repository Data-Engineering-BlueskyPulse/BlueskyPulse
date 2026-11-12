export function normalizeTimezone(value: string): string | null {
  const timezone = value.trim();
  if (timezone.toUpperCase() === 'UTC') return 'UTC';
  if (!timezone.includes('/')) return null;
  try {
    const canonical = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
    }).resolvedOptions().timeZone;
    return timezone.toLowerCase() === 'asia/ho_chi_minh'
      ? 'Asia/Ho_Chi_Minh'
      : canonical;
  } catch {
    return null;
  }
}

export const isSupportedTimezone = (timezone: string) =>
  normalizeTimezone(timezone) !== null;
