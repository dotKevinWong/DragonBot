/**
 * What a form shows once its save is answered: the stored row, but for the fields edited after the save was sent, which
 * stay as unsaved edits. Fields are compared by value.
 *
 * @param current the form now
 * @param sent    the form when the save was sent
 * @param stored  the row the server answered with
 * @param groups  fields that only make sense together: an edit to one keeps all of them
 */
export function withNewerEdits<T extends object>(current: T, sent: T, stored: T, groups: readonly (readonly (keyof T)[])[] = []): T {
  const edited = (key: keyof T): boolean => JSON.stringify(current[key]) !== JSON.stringify(sent[key]);
  const merged = { ...stored };
  for (const key of Object.keys(stored) as (keyof T)[]) {
    const together = groups.find((group) => group.includes(key)) ?? [key];
    if (together.some(edited)) merged[key] = current[key];
  }
  return merged;
}
