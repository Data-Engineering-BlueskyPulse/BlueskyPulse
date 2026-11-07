# 03 — Requirements

Trạng thái: đề xuất để anh duyệt. Người dùng đã có workspace/membership feature 02; trang mục tiêu /topics.

- **AC-01:** Default live chưa có adapter: meta available=false/reason=SOURCE_NOT_CONNECTED; UI ghi chưa kết nối, không hiển thị bảng/chart rỗng như số0. API dữ liệu trả 409; không tự fallback.
- **AC-02:** Chọn fixture qua env: meta/data luôn source_mode=fixture, fixture_id ổn định và workspace_id của principal. UI luôn có nhãn minh họa; workspace pipeline vẫn pending. Fixture không ghi dữ liệu PG/CH.
- **AC-03:** Request phải có UTC from/to căn phút, from<to, tối đa7 ngày; bucket minute/hour, timezone IANA, kind topic/hashtag, Top N5/10/20, 1–5 labels khác nhau khi xem series. Trả400 field_errors cho sai input, giữ cửa sổ đã yêu cầu, không âm thầm làm tròn.
- **AC-04:** Bucket giờ gom theo giờ UTC, biên lẻ phút chỉ lấy phần giao cửa sổ và đánh dấu clipped/partial. Timezone chỉ đổi nhãn hiển thị; timestamp UTC giữ microsecond ở evidence. Không lọc ngôn ngữ hoặc cộng thêm distinct/baseline/growth chưa có nguồn.
- **AC-05:** Fixture dùng labels đã lưu, chỉ post-create. Một bài nhiều label góp vào từng chuỗi; KPI mỗi label bằng tổng đóng góp bucket của nó, không cộng các nhãn thành số bài toàn tập. Top N tính toàn catalog cùng loại trong cùng cửa sổ, hòa điểm theo ID.
- **AC-06:** Hashtag trước/giữa khoảng theo dõi là null/not_tracked, không là0; partial interval hiển thị rõ chỉ đếm phần tracked. Topic/hashtag tracked và fixture coverage complete nhưng không có bài trả0. Toàn bộ không tracked → KPI null, không xếp Top.
- **AC-07:** Evidence đúng một label, cửa sổ/bucket đang chọn, lọc nhãn đã lưu; text có hashtag nhưng nhãn không lưu thì không match lại. Có pagination ổn định; rỗng giữ rỗng, không lấy bài ngoài cửa sổ; không tự mở URL dựa trên text.
- **AC-08:** Backend require analytics.read cho meta/labels/series/top, thêm evidence.read khi xem evidence. Chưa login401, thiếu quyền403; quyền đổi DB áp dụng request kế tiếp. Không nhận workspace_id/source credentials từ client để đổi scope.
- **AC-09:** FE có chọn loại nhãn, tối đa5 chuỗi, preset1h/24h/7d + custom UTC, timezone, bucket, Top N; chart/table toggle, legend/tooltip và drawer evidence. Bấm Top label chuyển selection sang label đó và query series/evidence đúng scope.
- **AC-10:** Đổi filter/query/logout: hủy hoặc bỏ response cũ, không để dữ liệu workspace trước xuất hiện. Loading/error/retry/empty/not-connected khác nhau; 401 dọn state về login, 403 refresh quyền không retry write; 5xx không giả rỗng hoặc tự logout.
- **AC-11:** Drawer có focus management/Escape/trả focus; mobile375/desktop1440 không overflow, điều khiển bằng bàn phím được; text evidence render plain text. Bảng số liệu có đủ đơn vị và thời gian thay cho chart.
- **AC-12:** Docker chạy bằng env sample; fixture default window cố định, timestamps không phụ thuộc ngày máy. Tests chạy DB/container riêng, giữ volumes/checkpoint/user changes; feature02 account/session/DB-outage regressions còn pass.

Ngoài scope: live queries/provisioning, dictionary CRUD (feature04), invitations/permission editor, auto refresh, baseline/alerts, BR khác. Caption chỉ nói “Bài mới theo nhãn trong dữ liệu minh họa”.
