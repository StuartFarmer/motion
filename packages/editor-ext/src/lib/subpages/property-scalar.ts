export const numberFormatLabels = {
  number: 'Number',
  separated: 'Number with separators',
  percent: 'Percent',
  USD: 'US Dollar (USD)',
  AUD: 'Australian dollar (AUD)',
  CAD: 'Canadian dollar (CAD)',
  SGD: 'Singapore dollar (SGD)',
  EUR: 'Euro (EUR)',
  GBP: 'Pound (GBP)',
  JPY: 'Yen (JPY)',
  RUB: 'Ruble (RUB)',
  INR: 'Rupee (INR)',
  KRW: 'Won (KRW)',
  CNY: 'Yuan (CNY)',
  BRL: 'Real (BRL)',
  TRY: 'Lira (TRY)',
  IDR: 'Rupiah (IDR)',
  CHF: 'Franc (CHF)',
  HKD: 'Hong Kong dollar (HKD)',
  NZD: 'New Zealand dollar (NZD)',
  SEK: 'Swedish krona (SEK)',
  NOK: 'Norwegian krone (NOK)',
} as const;

export type NumberSettings = {
  numberFormat?: keyof typeof numberFormatLabels;
  decimalPlaces?: number;
  showAs?: 'number' | 'bar' | 'ring';
};

export function isNumberSettings(input: unknown): input is NumberSettings {
  if (!input || typeof input !== 'object') return false;
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== null && prototype !== Object.prototype) return false;
  return Object.entries(input).every(([key, value]) => {
    switch (key) {
      case 'numberFormat':
        return (
          typeof value === 'string' && Object.hasOwn(numberFormatLabels, value)
        );
      case 'decimalPlaces':
        return Number.isInteger(value) && value >= 0 && value <= 5;
      case 'showAs':
        return value === 'number' || value === 'bar' || value === 'ring';
      default:
        return false;
    }
  });
}

export function formatNumber(
  value: number,
  settings: NumberSettings = {},
): string {
  const { numberFormat = 'number', decimalPlaces } = settings;
  if (numberFormat === 'number' && decimalPlaces === undefined)
    return String(value);
  const options: Intl.NumberFormatOptions = {
    useGrouping: numberFormat !== 'number',
  };
  if (numberFormat === 'percent') {
    options.style = 'percent';
  } else if (numberFormat !== 'number' && numberFormat !== 'separated') {
    options.style = 'currency';
    options.currency = numberFormat;
  }
  if (decimalPlaces !== undefined) {
    options.minimumFractionDigits = decimalPlaces;
    options.maximumFractionDigits = decimalPlaces;
  } else if (options.style !== 'currency') {
    options.maximumSignificantDigits = 21;
  }
  return new Intl.NumberFormat(undefined, options).format(value);
}

export type TextPropertyKind = 'text' | 'email' | 'url' | 'phone' | 'formula';

// The presets constrain the stored string. Link targets are constructed from validated values.
const email =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const phone = /^\+?[(\d][()\d .-]*\d$/;

export function acceptsText(
  kind: TextPropertyKind,
  value: unknown,
): value is string {
  if (typeof value !== 'string' || value.includes('\0')) return false;
  switch (kind) {
    case 'text':
    case 'formula':
      return value.length <= 10000;
    case 'email':
      return (
        value.length <= 254 && value.indexOf('@') <= 64 && email.test(value)
      );
    case 'phone':
      return (
        value.length <= 64 &&
        phone.test(value) &&
        /^\d{3,15}$/.test(value.replace(/\D/g, ''))
      );
    case 'url':
      if (value.length > 2048) return false;
      try {
        return ['http:', 'https:'].includes(new URL(value).protocol);
      } catch {
        return false;
      }
  }
}
