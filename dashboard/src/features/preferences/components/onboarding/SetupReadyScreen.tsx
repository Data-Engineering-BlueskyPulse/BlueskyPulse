import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { BrandName } from '../../../../components/shared/BrandName';
import { goalOption, shownFirst } from '../../lib/goals';
import type { ViewingPreferences } from '../../types/preferences.types';

// Confirms only what was saved. It never implies collection or processing.
export function SetupReadyScreen({
  preferences,
  topicName,
  isPersistent,
}: {
  preferences: ViewingPreferences;
  topicName: (id: string) => string;
  isPersistent: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const goal = goalOption(preferences.goal);
  const topics = preferences.selected_analytics_topic_ids;
  return (
    <div className="ob-screen min-h-[100dvh] bg-canvas">
      <div className="gen">
        <span className="brand">
          <BrandName />
        </span>
        <h1 ref={heading} tabIndex={-1}>
          Viewing preferences saved
        </h1>
        <ul>
          <li>
            <span
              className="gen-check text-good-ink font-bold"
              aria-hidden="true"
            >
              ✓
            </span>
            Goal: {goal.label}. Overview shows {shownFirst(goal.id, 1)[0]}{' '}
            first.
          </li>
          <li>
            <span
              className="gen-check text-good-ink font-bold"
              aria-hidden="true"
            >
              ✓
            </span>
            Topics:{' '}
            {topics.length
              ? topics.map(topicName).join(', ')
              : 'dashboard defaults'}
            .
          </li>
          <li>
            <span
              className={
                isPersistent ? 'gen-check text-good-ink font-bold' : 'gen-warn'
              }
              aria-hidden="true"
            >
              {isPersistent ? '✓' : '!'}
            </span>
            {isPersistent
              ? 'Saved in this browser for this workspace.'
              : 'Saved for this session only. Browser storage is unavailable.'}
          </li>
        </ul>
        <p className="note">
          Each Overview panel shows its own data source and coverage. Saving
          preferences does not start collection or change processing.
        </p>
        <div className="go">
          <Link className="btn" to="/" replace>
            Open Overview
          </Link>
        </div>
      </div>
    </div>
  );
}
