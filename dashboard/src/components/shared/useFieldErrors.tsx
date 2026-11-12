import { useEffect, useRef } from 'react';
import { ApiError } from '../../lib/http';

export type FieldErrors = ReturnType<typeof useFieldErrors>;

// Field-level validation errors of a filter form: marks and describes the invalid fields,
// renders their messages, and moves focus to the first invalid field when an error arrives.
export function useFieldErrors(error: unknown, errorIdPrefix: string) {
  const formRef = useRef<HTMLFormElement>(null);
  const errors = error instanceof ApiError ? error.fields : {};
  const errorId = (field: string) => `${errorIdPrefix}${field}`;
  useEffect(() => {
    if (error)
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [error]);
  return {
    formRef,
    describe: (field: string) => ({
      'aria-invalid': Boolean(errors[field]),
      'aria-describedby': errors[field] ? errorId(field) : undefined,
    }),
    message: (field: string) =>
      errors[field] ? (
        <small className="form-error" id={errorId(field)}>
          {errors[field]}
        </small>
      ) : null,
  };
}
