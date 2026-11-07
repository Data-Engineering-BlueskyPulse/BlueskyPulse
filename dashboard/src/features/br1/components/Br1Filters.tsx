import type { Query, Label } from '../types/br1.types';
export function Br1Filters({ value, labels, busy, end, change, kind, apply }: { value: Query; labels: Label[]; busy: boolean; end: string; change: (q: Query) => void; kind: (k: Query['kind']) => void; apply: () => void }) {
  return <form className="br1-filters" onSubmit={e => { e.preventDefault(); apply(); }}><fieldset disabled={busy}>
    <label>Loại nhãn<select value={value.kind} onChange={e => kind(e.target.value as Query['kind'])}><option value="topic">Chủ đề</option><option value="hashtag">Hashtag</option></select></label>
    <label>Khoảng xem<select value="" onChange={e => { const hours = Number(e.target.value); change({ ...value, to: end, from: new Date(Date.parse(end) - hours * 3600000).toISOString() }); }}><option value="" disabled>Tùy chỉnh / chọn nhanh</option><option value="1">1 giờ</option><option value="24">24 giờ</option><option value="168">7 ngày</option></select></label>
    <label>Từ (UTC)<input value={value.from} onChange={e => change({ ...value, from: e.target.value })} required /></label>
    <label>Đến (UTC, không gồm biên)<input value={value.to} onChange={e => change({ ...value, to: e.target.value })} required /></label>
    <label>Bucket<select value={value.bucket} onChange={e => change({ ...value, bucket: e.target.value as Query['bucket'] })}><option value="hour">1 giờ</option><option value="minute">1 phút</option></select></label>
    <label>Múi giờ hiển thị<input value={value.timezone} onChange={e => change({ ...value, timezone: e.target.value })} required /></label>
    <label>Top N<select value={value.top_n} onChange={e => change({ ...value, top_n: Number(e.target.value) })}>{[5, 10, 20].map(n => <option key={n}>{n}</option>)}</select></label>
    <div className="br1-labels" role="group" aria-label="Nhãn so sánh (tối đa 5)">{labels.map(l => <label key={l.id}><input type="checkbox" checked={value.labels.includes(l.id)} disabled={!value.labels.includes(l.id) && value.labels.length >= 5} onChange={e => change({ ...value, labels: e.target.checked ? [...value.labels, l.id] : value.labels.filter(id => id !== l.id) })} />{l.name}</label>)}</div>
    <button className="button primary" disabled={!value.labels.length}>{busy ? 'Đang tải…' : 'Áp dụng bộ lọc'}</button>
  </fieldset></form>;
}
