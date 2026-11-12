export const languageCodes = (value: string) =>
  value
    .split(',')
    .map((code) => code.trim())
    .filter(Boolean);
