import { ApiError } from '../../lib/http';
export function FormFeedback({ error }: { error: unknown }) {
  if (!error) return null;
  return <div role="alert" className="form-error"><p>{error instanceof Error ? error.message : 'Thao tác chưa thành công.'}</p>
    {error instanceof ApiError && Object.entries(error.fields).map(([field, message]) => <p id={`error-${field}`} key={field}>{message}</p>)}
  </div>;
}
