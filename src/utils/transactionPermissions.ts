/** Managers may delete only their own documents; senior users can manage every school. */
export function canDeleteTransaction(
  isSenior: boolean,
  registeredBy: string | number | null | undefined,
  currentUserId: string | number | null | undefined,
): boolean {
  if (isSenior) return true;
  if (registeredBy == null || currentUserId == null) return false;
  const ownerId = String(registeredBy).trim();
  const userId = String(currentUserId).trim();
  return ownerId !== '' && userId !== '' && ownerId === userId;
}
