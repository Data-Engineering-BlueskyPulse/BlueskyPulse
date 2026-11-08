export function postLink(subjectUri: string) {
  const match =
    /^at:\/\/(did:[a-z0-9]+:[A-Za-z0-9._:-]+)\/app\.bsky\.feed\.post\/([A-Za-z0-9._~:-]+)$/.exec(
      subjectUri,
    );
  return match && subjectUri.length <= 2048
    ? `https://bsky.app/profile/${encodeURIComponent(match[1])}/post/${encodeURIComponent(match[2])}`
    : null;
}
