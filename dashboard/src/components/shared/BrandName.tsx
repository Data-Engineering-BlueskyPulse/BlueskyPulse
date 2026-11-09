// Product mark and name; the caller chooses the wrapper (link or plain text).
export function BrandName() {
  return (
    <>
      <span className="brand-symbol" aria-hidden="true">
        ⌁
      </span>
      BlueskyPulse
    </>
  );
}
