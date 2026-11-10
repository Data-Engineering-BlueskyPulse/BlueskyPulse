import { Sparkline } from '../../../components/charts/Sparkline';

// Fixed, clearly labelled demo series: the sign-in page has no session, so it
// cannot read workspace analytics. These are not live counts.
const DEMO_NEW_POSTS_PER_HOUR = [
  18, 14, 11, 9, 8, 10, 15, 24, 33, 41, 46, 44, 39, 42, 48, 52, 47, 40, 36, 31,
  28, 25, 22, 20,
];

export function AuthPreviewChart() {
  return (
    <figure className="auth-preview">
      <Sparkline
        values={DEMO_NEW_POSTS_PER_HOUR}
        color="var(--accent)"
        height={44}
        area
      />
      <figcaption>
        AI &amp; Machine Learning · new posts per hour, last 24 hours · demo
        data
      </figcaption>
    </figure>
  );
}
