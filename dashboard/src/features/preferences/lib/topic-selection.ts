export function availableTopicIds(
  selectedIds: string[],
  catalogue: readonly { id: string }[],
) {
  const availableIds = new Set(catalogue.map((label) => label.id));
  return selectedIds.filter((id) => availableIds.has(id));
}
