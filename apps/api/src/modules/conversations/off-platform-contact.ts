export function detectOffPlatformContact(body: string) {
  const emails = body.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi) ?? [];
  const phones = (body.match(/(?<!\w)(?:\+?\d|\(\d{2,5}\))[\d ().-]{7,24}\d(?!\w)/g) ?? [])
    .map((value) => value.replace(/\D/g, ''))
    .filter((digits) => digits.length >= 9 && digits.length <= 15);
  const platforms = [
    ...new Set(
      (
        body.match(
          /\b(?:whats\s?app|telegram|signal|snapchat|wechat|viber|facebook\s+messenger)\b/gi,
        ) ?? []
      ).map((term) => term.toLowerCase()),
    ),
  ];
  if (!emails.length && !phones.length && !platforms.length) return null;
  return {
    emailCount: emails.length,
    phoneCount: phones.length,
    platforms,
  };
}
