import { useEffect, useState } from 'react';
import type { Meta } from '../../../types/analytics.types';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { matchesAppliedLanguageContext } from '../lib/language-context';
import { getLanguageHashtags } from '../api/language-analytics.api';
import {
  languageName,
  type LanguageCatalogue,
  type LanguageHashtags,
  type LanguageQuery,
} from '../types/language-analytics.types';
export function TopLanguageHashtags({
  query,
  languages,
  reportError,
  expectedMeta,
}: {
  query: LanguageQuery;
  expectedMeta: Meta;
  languages: LanguageCatalogue['languages'];
  reportError: (failure: unknown) => Promise<void>;
}) {
  const [lang, setLang] = useState('');
  const [topN, setTopN] = useState(10);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<LanguageHashtags | null>(null);
  const [error, setError] = useState<unknown>();
  const [isLoading, setIsLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError(undefined);
    setIsLoading(false);
    if (!lang || query.scope === 'topic') return () => controller.abort();
    setIsLoading(true);
    void getLanguageHashtags(query, lang, topN, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        const { data } = response;
        if (
          data.lang !== lang ||
          !matchesAppliedLanguageContext(response, {
            meta: expectedMeta,
            query,
          })
        )
          throw new Error(
            'Hashtag results must match the applied language and window. Retry the request.',
          );
        setResult(data);
      })
      .catch(async (failure) => {
        if (!controller.signal.aborted) {
          setError(failure);
          await reportError(failure);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [query, lang, topN, retry, reportError, expectedMeta]);
  return (
    <section className="analytics-panel">
      <h2>Top hashtags</h2>
      {query.scope === 'topic' ? (
        <p>
          Top hashtags are unavailable for topic scope. Switch to All posts to
          explore monitored hashtags.
        </p>
      ) : (
        <>
          <p>
            Distinct active posts per stored monitored hashtag, in the applied
            window. A post can contribute to more than one hashtag.
          </p>
          <div className="language-panel-controls flex flex-wrap gap-[1rem]">
            <label>
              Hashtag language
              <select
                name="hashtag_language"
                value={lang}
                onChange={(event) => {
                  setResult(null);
                  setLang(event.target.value);
                }}
              >
                <option value="">Select a language</option>
                {query.langs.map((code) => (
                  <option key={code} value={code}>
                    {languageName(code, languages)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Top hashtags count
              <select
                name="hashtag_top_n"
                value={topN}
                onChange={(event) => {
                  setResult(null);
                  setTopN(Number(event.target.value));
                }}
              >
                {[5, 10, 20].map((count) => (
                  <option key={count}>{count}</option>
                ))}
              </select>
            </label>
            {!!lang && (
              <button
                className="button"
                onClick={() => {
                  setLang('');
                  setResult(null);
                }}
              >
                Close hashtags
              </button>
            )}
          </div>
          <FormFeedback error={error} />
          {!!error && (
            <button
              className="button"
              onClick={() => setRetry((value) => value + 1)}
            >
              Retry hashtags
            </button>
          )}
          {isLoading && <p role="status">Loading hashtags…</p>}
          {result?.top_hashtags_status === 'ready' &&
            (result.top_hashtags?.length ? (
              <div className="post-volume-table overflow-x-auto">
                <table aria-label="Top language hashtags">
                  <thead>
                    <tr>
                      <th scope="col">Hashtag</th>
                      <th scope="col">Active posts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.top_hashtags.map((tag) => (
                      <tr key={tag.hashtag}>
                        <th scope="row">#{tag.hashtag}</th>
                        <td>{tag.active_post_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p role="status">
                No monitored hashtags have active posts in this window.
              </p>
            ))}
        </>
      )}
    </section>
  );
}
