/**
 * The words people agree to when they subscribe. The version and the exact text are stored with
 * every consent. Change the version whenever the wording changes.
 */
const VERSION = "2026-12-22";

export function consentStatement(name: string, tracking: boolean) {
  const base = `You’ll get an email when ${name} publishes an update. Unsubscribe at any time with the link in every email.`;
  return tracking
    ? { version: `${VERSION}+tracking`, text: `${base} ${name} can see whether you open these emails and which links you click.` }
    : { version: VERSION, text: base };
}
