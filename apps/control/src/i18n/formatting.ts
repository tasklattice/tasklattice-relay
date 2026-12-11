export function createLocaleFormatters(locale: string, timeZone: string) {
  function formatDate(value: string | number | Date, options: Intl.DateTimeFormatOptions = {}): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone, ...options }).format(date);
  }

  function formatDateTime(value: string | number | Date, options: Intl.DateTimeFormatOptions = {}): string {
    return formatDate(value, { timeStyle: "short", ...options });
  }

  function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
    return new Intl.NumberFormat(locale, options).format(value);
  }

  function formatCurrency(value: number, currency = "USD", options?: Intl.NumberFormatOptions): string {
    return formatNumber(value, { ...options, style: "currency", currency });
  }

  function formatRelativeTime(value: number, unit: Intl.RelativeTimeFormatUnit): string {
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(value, unit);
  }

  return { locale, timeZone, formatDate, formatDateTime, formatNumber, formatCurrency, formatRelativeTime };
}
