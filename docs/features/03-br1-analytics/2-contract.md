# 03 — Contract đã duyệt

Prefix /api/v1. JSON snake_case. HTTP session/CSRF và error shape kế thừa feature02. Thứ tự: BE shared meta + fixture/BR1 → FE → Docker acceptance. Không thêm dependency hoặc migration.

## Endpoint và quyền

| GET endpoint | Query | Result data | Quyền |
|---|---|---|---|
| /analytics/meta | none | capabilities, fixture bounds/defaults, available/reason | analytics.read |
| /analytics/br1/labels | kind | labels[{id,name}], không keyword/rule/config | analytics.read |
| /analytics/br1/series | common + labels lặp | series[{label_id,name,total,status,buckets}] | analytics.read |
| /analytics/br1/top | common + top_n | items[{label_id,name,count,status}] | analytics.read |
| /analytics/br1/evidence | common + label + offset + limit | items, offset, limit, total, has_more | analytics.read + evidence.read |

Labels là facet phân tích, không phải dictionary configuration API; quyền topics.read/hashtags.read dành cho cấu hình feature04. UI tắt drawer nếu thiếu evidence.read; gọi trực tiếp vẫn403. Mọi endpoint resolve workspace từ principal qua WorkspaceAccess; không nhận workspace_id. Không có API chọn mode/nguồn theo request.

## Query

- common: kind=topic|hashtag, from/to bắt buộc ISO8601 UTC Z, microseconds tối đa6; phải căn phút; bucket=minute|hour, timezone mặc định Asia/Ho_Chi_Minh (ZoneId hợp lệ). from<to, duration<=7d. Label ID đúng catalog nguyên văn, không rematch/normalize keyword trong feature này.
- series labels=tech&labels=news, 1–5 khác nhau. top_n bắt buộc thuộc5/10/20 cho top. Evidence label đúng1, offset default0>=0<=10000, limit default20 thuộc20/50. Evidence cần bucket để giữ context, không đổi cách lọc event.
- Mỗi endpoint reject query không biết/param scalar bị lặp. labels được lặp chỉ ở series. Case invalid/offset/timezone/type →400 VALIDATION_ERROR + field_errors; unknown label404 LABEL_NOT_FOUND; không có membership404 WORKSPACE_NOT_FOUND. Cửa sổ ngoài fixture bounds400 FIXTURE_WINDOW_OUT_OF_RANGE. Validate query shape/time trước gọi provider; lookup label ID thực hiện sau availability.
- series tối đa10000 points tổng các chuỗi; vượt trả400 TOO_MANY_POINTS, không tự đổi bucket. 24h phút ×5=7200 hợp lệ. Không có filter lang.
- Quyền kiểm tra trước availability; live pending data endpoints409 SOURCE_NOT_CONNECTED cùng error shape feature02, không response200 empty. Meta vẫn200 với available=false. Invalid mode làm app fail startup, không fallback.

## Response chung

Mọi endpoint phân tích thành công dùng {data,meta}:

```text
meta = {workspace_id, source_mode:live|fixture, fixture_id:string|null,
 window:{from,to,timezone,bucket}|null, unit:"post_create"|null,
 last_updated_at:UTC, coverage:{status:complete|partial|unknown,gaps:[]},
 pending:null, processing_progress:null, config_snapshot:null, config_applied:null}
```

last_updated_at là lúc tính response, không phải watermark Silver. Meta endpoint/labels không có window/unit. Live meta coverage unknown; fixture data coverage complete CHỈ trong thế giới dữ liệu minh họa, không là coverage pipeline thật. Config snapshot null: chưa có batch snapshot persisted. fixture_id=br1-demo-v1 định danh dataset, không thay config_snapshot.

Meta data: {available,reason:null|SOURCE_NOT_CONNECTED,capabilities:{br1,evidence}, defaults:{kind,labels,from,to,bucket,timezone,top_n}|null, fixture_bounds:{from,to}|null}. Defaults fixture lấy cố định24h; live chưa available không trả khoảng giả. Evidence capability xét cả mode và evidence.read. Các response có Cache-Control:no-store.

Bucket: {from,to,count:int|null,status:complete|partial|not_tracked,clipped:boolean}. Buckets chạy theo UTC floor phút/giờ, from/to trả PHẦN GIAO window, không round request. Giờ lẻ biên giữ phút qua từng event fixture, không cộng cả giờ. Status partial khi clipped hoặc giao tracking chỉ một phần; phần không tracked không gán0. Tooltip nêu phần cửa sổ thực tế. total nullable; status của tổng partial khi có khoảng không tracked/partial, not_tracked nếu tất cả null, còn lại complete. count/total là số trong phần đã theo dõi; không suy số bài ngoài phần đó.

Top: cùng phép đếm với series; count giảm, tie label_id tăng; bỏ label không tracked toàn cửa sổ, giữ tracked count0. Không dùng selection1–5 để giới hạn ứng viên Top. Không tạo “tổng tất cả nhãn”.

Evidence: items[{record_uri,author_did,event_time,text,lang,label_ids}] (label_ids là stored array của kind đang query), sort event_time DESC rồi record_uri ASC, offset pagination trên immutable fixture; total là số item toàn cửa sổ cho label. event_time giữ microsecond, so sánh [from,to); không include event đúng to. Chỉ nhãn stored trong mảng; text plain, không dangerouslySetInnerHTML. URI fixture là synthetic, không tạo external link giả.

## Dataset và số đối soát

Default window W=[2026-11-01T00:00:00Z,2026-11-02T00:00:00Z). Fixture bounds=[2026-10-26T00:00:00Z,2026-11-02T00:00:00Z) để preset7d dùng được; các ngày trước W không có post và synthetic coverage complete. p8 là sentinel đúng to, không góp trong mọi query hợp lệ. Topics tech/news/quiet; tags alpha/beta/untracked. alpha tracked toàn W; beta [00:30,01:30) và [03:00,24:00); untracked không có interval. Mỗi post có URI synthetic khác nhau, operation=create; resource lưu event_time + stored arrays + text, tuyệt đối không sinh theo Math.random/now.

| Post | Giờ UTC ngày01 | topic_ids stored | hashtags stored |
|---|---|---|---|
| p1 | 00:00:00.000000 | tech | alpha |
| p2 | 00:29:59.999999 | tech | alpha |
| p3 | 00:30:00.000000 | tech,news | alpha,beta |
| p4 | 01:00:00.000000 | news | beta |
| p5 | 01:30:00.000000 | news | [] |
| p6 | 03:00:00.000000 | tech | beta |
| p7 | 23:59:59.999999 | tech | alpha,beta |
| p8 | ngày02 00:00:00 | tech | alpha |

Text p2/p5 có #beta nhưng stored array không beta. Full W: tech5, news3, quiet0, alpha4, beta4, untracked null. Tech+news=8 khác union7; p8 bị loại. Beta hour00/01 partial count1/1, hour02 null, hour03 count1, hour23 count1. Các giờ tracked còn lại0. Đây là acceptance oracle, không phải fixture tự tính expected để kiểm chính nó.

## Nguồn và khác biệt hiện trạng

Đối chiếu docs/04_serving_vi.md phần B, docs/visualization_vi.md mục3.2–4, migrations001–003 ClickHouse và backend/db001–002. Rollup giữ sum states, event_time UTC; chưa có file query BR1 trong clickhouse/queries. Runtime cần sumMerge khi có adapter live sau này. Không sửa MV, không replay/backfill. Chọn grain hour chỉ khi hai biên căn giờ; biên lẻ dùng minute trong adapter tương lai. Fixture filter event trực tiếp nên tương đương biên này; không tuyên bố đã đối soát runtime SQL.

Implement clarification: timezone phải thuộc available IANA IDs (không SystemV/offset aliases); FE kiểm Intl hỗ trợ trước query để tránh crash chart. Last_updated_at dùng Clock UTC, không phải giờ event.
