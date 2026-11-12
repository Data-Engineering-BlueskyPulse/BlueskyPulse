// Shown after every catalogue save: saved is not the same as applied.
export const savedMessage = (what: string) =>
  `${what} saved. It applies from the next processing batch; the pipeline does not confirm it.`;
