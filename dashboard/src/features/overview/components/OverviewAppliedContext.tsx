import type { OverviewContext } from '../types/overview.types';

export function OverviewAppliedContext({
  context,
  topicName,
  goalLabel,
}: {
  context: OverviewContext;
  topicName: (id: string) => string;
  goalLabel: string;
}) {
  const topicCount = context.topics.length;
  return (
    <section className="applied" aria-label="Applied overview filters">
      <p>
        <b>
          {topicCount} {topicCount === 1 ? 'topic' : 'topics'}
        </b>{' '}
        ({context.topics.map(topicName).join(', ')}) ·{' '}
        <span>
          Active topic: {topicName(context.activeTopic)} ({context.activeTopic}
          ).
        </span>{' '}
        · [{context.from}, {context.to}) UTC · Display timezone:{' '}
        {context.timezone} · Ordered for {goalLabel}
      </p>
    </section>
  );
}
