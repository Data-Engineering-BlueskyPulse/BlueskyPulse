import { useState } from 'react';
import { useBr1 } from '../hooks/useBr1';
import { Br1Filters } from '../components/Br1Filters';
import { Br1Summary } from '../components/Br1Summary';
import { Br1Chart } from '../components/Br1Chart';
import { Br1Table } from '../components/Br1Table';
import { Br1TopList } from '../components/Br1TopList';
import { EvidenceDrawer } from '../components/EvidenceDrawer';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import type { Query, Bucket } from '../types/br1.types';
export function Br1Page() {
 const model = useBr1(); const [table, setTable] = useState(false); const [evidence, setEvidence] = useState<{ query: Query; label: string } | null>(null);
 const close = () => setEvidence(null);
 function open(label: string, b: Bucket) { if (model.applied) setEvidence({ query: { ...model.applied, from: b.from, to: b.to }, label }); }
 return <section className="br1-page"><header className="page-heading"><span className="availability">BR1 · BÀI MỚI THEO NHÃN</span><h1>Chủ đề &amp; hashtag</h1><p>Đọc diễn biến bài mới theo từng nhãn trong dữ liệu đã quan sát.</p></header>
  {model.source?.meta.source_mode === 'fixture' && <p className="br1-fixture">Dữ liệu minh họa · br1-demo-v1 · Nguồn pipeline vẫn chưa kết nối</p>}
  <FormFeedback error={model.error} />{!!model.error && <button className="button" onClick={() => { close(); void model.bootstrap(); }}>Thử lại BR1</button>}
  {model.source && !model.source.data.available && <section className="br1-panel"><h2>Chưa kết nối nguồn dữ liệu</h2><p>Workspace chưa có nguồn phân tích. Liên hệ Admin để kết nối nguồn khi dữ liệu sẵn sàng.</p></section>}
  {model.source?.data.available && model.draft && <Br1Filters value={model.draft} labels={model.labels} busy={model.busy} end={model.source.data.fixture_bounds!.to} change={q => { close(); model.setDraft(q); }} kind={k => { close(); void model.kind(k); }} apply={() => { close(); void model.execute(model.draft!); }} />}
  {model.busy && <p role="status">Đang tải BR1…</p>}
  {model.result && model.applied && <><p className="empty-note">[{model.applied.from}, {model.applied.to}) · {model.applied.timezone} · Tính lúc {model.result.updated}. Không cộng nhãn chồng lấn thành tổng bài toàn tập.</p><Br1Summary series={model.result.series} /><section className="br1-panel"><div className="br1-panel-heading"><h2>Số bài mới theo thời gian</h2><button className="button" onClick={() => setTable(v => !v)}>{table ? 'Xem biểu đồ' : 'Xem bảng số liệu'}</button></div>{table ? <Br1Table key={JSON.stringify(model.applied)} series={model.result.series} canEvidence={model.source?.data.capabilities.evidence ?? false} open={open} /> : <Br1Chart key={JSON.stringify(model.applied)} series={model.result.series} timezone={model.applied.timezone} canEvidence={model.source?.data.capabilities.evidence ?? false} open={open} />}</section><Br1TopList items={model.result.top} choose={id => { close(); const q = { ...model.applied!, labels: [id] }; model.setDraft(q); void model.execute(q); }} /></>}
  {evidence && <EvidenceDrawer query={evidence.query} label={evidence.label} close={close} fail={model.fail} />}
 </section>;
}
