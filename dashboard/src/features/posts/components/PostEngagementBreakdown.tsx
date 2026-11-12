import { HorizontalBarChart } from '../../../components/charts/HorizontalBarChart';
import {
  interactionTypes,
  type PostDetail,
  type PostWeights,
} from '../types/top-posts.types';

export function PostEngagementBreakdown({
  detail,
  weights,
}: {
  detail: PostDetail;
  weights: PostWeights;
}) {
  const counts = {
    like: detail.item.likes,
    repost: detail.item.reposts,
    reply: detail.item.replies,
    quote: detail.item.quotes,
  };
  const points = interactionTypes.map((type) => ({
    id: type,
    label: type,
    value: counts[type],
    description: `${type}: ${counts[type]} raw interactions`,
  }));
  return (
    <>
      <h3>Raw interactions by type</h3>
      <HorizontalBarChart
        points={points}
        label="Raw interaction counts by type"
      />
      <table>
        <caption>Weighted score breakdown</caption>
        <thead>
          <tr>
            <th>Type</th>
            <th>Raw count</th>
            <th>Weight</th>
            <th>Score contribution</th>
          </tr>
        </thead>
        <tbody>
          {interactionTypes.map((type) => (
            <tr key={type}>
              <td>{type}</td>
              <td>{counts[type]}</td>
              <td>{weights[type]}</td>
              <td>{detail.contributions[type]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Weighted score: {detail.item.score}. Self-engagement is included.</p>
    </>
  );
}
