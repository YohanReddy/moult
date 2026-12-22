/** Reports a visit without holding up the page. Does nothing for readers who ask not to be counted. */
export function sendVisit(endpoint: string, visit: object) {
  const { doNotTrack, globalPrivacyControl } = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (doNotTrack === "1" || globalPrivacyControl) return;
  navigator.sendBeacon(endpoint, JSON.stringify(visit));
}
