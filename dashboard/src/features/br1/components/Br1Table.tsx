import { useState } from 'react';
import type { Series, Bucket } from '../types/br1.types';
import { statusText } from '../types/br1.types';
export function Br1Table({ series, canEvidence, open }: { series: Series[]; canEvidence: boolean; open: (id: string, b: Bucket) => void }) {
 const [page, setPage] = useState(0); const rows = series.flatMap(s => s.buckets.map(b => ({ s, b }))); const pages = Math.max(1, Math.ceil(rows.length / 50));
 return <><div className="br1-table-wrap"><table><caption>Số bài mới theo nhãn và bucket UTC</caption><thead><tr><th>Nhãn</th><th>Từ → đến (UTC)</th><th>Bài mới</th><th>Trạng thái</th><th>Căn cứ</th></tr></thead><tbody>{rows.slice(page * 50, (page + 1) * 50).map(({ s, b }) => <tr key={s.label_id + b.from}><td>{s.name}</td><td>{b.from}<br />{b.to}</td><td>{b.count ?? '—'}</td><td>{statusText(b.status)}</td><td>{canEvidence && <button className="button" onClick={() => open(s.label_id, b)}>Xem bài</button>}</td></tr>)}</tbody></table></div><div className="br1-paging"><button className="button" disabled={page === 0} onClick={() => setPage(v => v - 1)}>Trang trước</button><span>{page + 1}/{pages}</span><button className="button" disabled={page + 1 >= pages} onClick={() => setPage(v => v + 1)}>Trang sau</button></div></>;
}
