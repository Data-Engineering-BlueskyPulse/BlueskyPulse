// One readable sentence for any failure, shared by inline feedback and toasts.
export const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'The operation could not be completed.';
