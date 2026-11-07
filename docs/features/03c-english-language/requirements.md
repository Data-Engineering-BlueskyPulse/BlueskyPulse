# Requirements

- Translate navigation labels, descriptions, forms, placeholders, empty states, loading states, charts, tables, dialogs, and accessibility labels into English.
- Return English validation, authentication, authorization, session, data-source, and availability error messages. Preserve API error codes and status codes.
- Set the HTML document language to `en` and use `en-US` for formatted chart timestamps. Preserve UTC boundaries and the selected IANA timezone.
- Translate demo topic names and posts; set demo post language metadata to `en`. Preserve fixture IDs, counts, timestamps, and relationships.
- Update frontend tests and Playwright selectors to match the English interface. Assert English validation/login messages and frontend fallback errors.
- Keep existing shared documentation intact; append language conventions at the end.
- Verify frontend format, lint, typecheck, tests, and build; verify backend format and tests. Report browser checks separately.
