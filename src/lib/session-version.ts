/** Cookie version 0 matches accounts that have never changed a password. */
export function sessionVersionMatches(
  cookieVersion: number | undefined,
  storedVersion: number,
): boolean {
  return (cookieVersion ?? 0) === storedVersion;
}
