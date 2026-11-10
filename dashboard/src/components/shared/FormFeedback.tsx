import { ApiError } from '../../lib/http';
import { errorMessage } from '../../lib/error-message';

export function FormFeedback({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div role="alert" className="form-error">
      <p>{errorMessage(error)}</p>
      {error instanceof ApiError &&
        Object.entries(error.fields).map(([field, message]) => (
          <p id={`error-${field}`} key={field}>
            {message}
          </p>
        ))}
    </div>
  );
}
