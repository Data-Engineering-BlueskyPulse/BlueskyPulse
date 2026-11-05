# Tài Liệu Thiết Kế BlueskyPulse — Nghiệp vụ và dữ liệu

**Phiên bản:** 1.0.5

**Ngày cập nhật:** 2026-10-31

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Bản tóm lược từ [kế hoạch đề tài](blueskypulse_project_plan_vi.md); đề tài chưa được xác nhận với giảng viên.

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Bối cảnh và mục tiêu nghiệp vụ](#a-bối-cảnh-và-mục-tiêu-nghiệp-vụ)
- [B. Khái niệm và quy ước dữ liệu](#b-khái-niệm-và-quy-ước-dữ-liệu)
- [C. Sáu nghiệp vụ cốt lõi](#c-sáu-nghiệp-vụ-cốt-lõi)
- [D. Nguồn dữ liệu đầu vào](#d-nguồn-dữ-liệu-đầu-vào)
- [E. Dữ liệu đầu ra và giới hạn diễn giải](#e-dữ-liệu-đầu-ra-và-giới-hạn-diễn-giải)

## Lịch sử thay đổi

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| 1.0.0 | 2026-10-17 | Tách phần nghiệp vụ, dữ liệu đầu vào và đầu ra từ kế hoạch đề tài. |
| 1.0.1 | 2026-10-17 | Bổ sung tên tiếng Anh và giải nghĩa các thuật ngữ nghiệp vụ, dữ liệu. |
| 1.0.2 | 2026-10-22 | Chốt BR3 score mặc định hệ số 1, cho phép tùy chỉnh; cập nhật vai trò getPosts bổ sung metadata trước khi nạp tương tác. |
| 1.0.3 | 2026-10-22 | Làm rõ cấu hình topic/watchlist do nhóm hoặc người dùng tạo, lưu Database ứng dụng; phân biệt với dữ liệu Bluesky và tham số query. |
| 1.0.4 | 2026-10-22 | Cập nhật BR3 tính cả self-engagement; giữ nguyên quy ước loại self-engagement của BR6. |
| 1.0.5 | 2026-10-31 | Đồng bộ thời gian: create-only dùng record.createdAt làm event_time, chuẩn hóa/lưu UTC; frontend chuyển múi giờ hiển thị. |

## A. Bối cảnh và mục tiêu nghiệp vụ

BlueskyPulse là đề tài **theo dõi và phân tích thảo luận trên mạng xã hội (social listening)** trên Bluesky dành cho một **công ty dịch vụ truyền thông số (digital media agency)** phục vụ khách hàng là thương hiệu và tòa soạn. Agency cần biết chủ đề nào đang thu hút chú ý, khi nào thương hiệu được nhắc đến bất thường, bài đăng nào đáng xem và tài khoản nào có thể hợp tác.

Ba mục tiêu nghiệp vụ là: phản ứng sớm với xu hướng hoặc biến động truyền thông; chọn nội dung và thị trường ưu tiên dựa trên số liệu; giảm thời gian tìm bài đăng và tài khoản bằng cách thủ công.

| Nhóm người dùng | Quyết định cần hỗ trợ | Nghiệp vụ |
|---|---|---|
| Đội chiến lược nội dung | Chọn chủ đề và thời điểm đăng bài | BR1, BR5 |
| Quản lý thương hiệu/PR | Phản ứng với biến động về thương hiệu | BR2 |
| Biên tập viên/nhà báo | Chọn bài đăng làm nguồn tham khảo hoặc đưa tin | BR3 |
| Nhà phân tích thị trường | Chọn ngôn ngữ/thị trường cần ưu tiên | BR4 |
| Quản lý hợp tác | Lập danh sách tác giả cần tìm hiểu và liên hệ | BR6 |

## B. Khái niệm và quy ước dữ liệu

- **Bài đăng (post):** nội dung công khai trên Bluesky, có URI định danh, tác giả, thời gian, văn bản và có thể có ngôn ngữ, hashtag, thông tin trả lời hoặc trích dẫn.
- **Chủ đề (topic):** được nhận diện bằng hashtag hoặc bộ từ khóa (`topic_dictionary`) do nhóm hoặc người dùng định nghĩa và lưu trong Database ứng dụng của nhóm. Một bài có thể thuộc nhiều chủ đề. Hashtag được chuẩn hóa về chữ thường và chỉ tính một lần cho mỗi bài.
- **Tương tác nhận được (received engagement):** lượt thích (like), đăng lại (repost), trả lời (reply) và trích dẫn bài đăng (quote) hướng tới một bài; có thể tổng hợp tiếp theo tác giả bài đó. Tương tác do chính tác giả thực hiện trên bài của mình (self-engagement) được tính cho BR3; BR6 vẫn loại các tương tác này.
- **Nhóm bài theo ngôn ngữ (language group):** nhóm **bài đăng** được gắn cùng ngôn ngữ, chẳng hạn `vi` hoặc `en`. Cụm “cộng đồng ngôn ngữ” trong kế hoạch chỉ nhóm bài này, không khẳng định người đăng tạo thành một cộng đồng có quan hệ với nhau. Theo quy ước đề tài, lấy ngôn ngữ đầu tiên trong `langs`, chuẩn hóa mã như `en-US` thành `en`; thiếu thì xếp `unknown`.
- **Thời gian sự kiện (event time):** trong phạm vi create-only, dùng `record.createdAt` của chính post/like/repost làm `event_time`; reply/quote dùng giờ tạo post nguồn. Parse offset nguồn rồi chuyển về UTC (+00:00), giữ microsecond. `post_created_at` là giờ tạo post, `subject_created_at` là giờ tạo bài đích; không lấy giờ tạo bài đích thay giờ phát sinh tương tác. `time_us`/`payload.time`, giờ collector nhận và giờ xử lý được giữ riêng để truy vết.
- **Múi giờ lưu trữ và hiển thị (storage/display time zone):** processing chuẩn hóa UTC; ClickHouse lưu các mốc sự kiện bằng `DateTime64(6, 'UTC')`, bucket phút/giờ cũng theo UTC. API trả timestamp kèm `Z` hoặc `+00:00`. Frontend tự chuyển múi giờ hiển thị theo lựa chọn người dùng; không cộng sẵn 7 giờ trước khi ghi dữ liệu.
- **Bản ghi bị xóa (deleted record):** bài đã xóa không còn trong danh sách xếp hạng; like/repost bị xóa phải được trừ khỏi các chỉ số tương tác.

| Thuật ngữ | Nghĩa trong đề tài |
|---|---|
| **Hashtag** | Nhãn chủ đề có dấu `#`, ví dụ `#AI`. |
| **Watchlist** | Danh sách từ khóa/thương hiệu người dùng chọn để theo dõi thường xuyên. |
| **Lượt nhắc đến (mention)** | Bài đăng có chứa từ khóa thuộc watchlist, theo quy tắc khớp từ khóa đã định. |
| **Cửa sổ thời gian (time window)** | Khoảng dùng để đếm số bài/tương tác, ví dụ một giờ gần nhất. |
| **Mức nền (baseline)** | Mức hoạt động thông thường trước đó, dùng làm mốc so sánh biến động. |
| **Ngưỡng cảnh báo (alert threshold)** | Mức mà số liệu phải vượt qua để phát cảnh báo. |
| **Điểm tương tác (engagement score)** | Điểm tổng hợp các loại tương tác theo trọng số để xếp hạng bài. |
| **Bản đồ nhiệt (heatmap)** | Bảng màu cho thấy ô thứ × giờ nào có nhiều bài hoặc tương tác hơn. |
| **DID / URI / handle** | DID là định danh ổn định của tài khoản; URI là định danh của bài hoặc tương tác; handle là tên tài khoản dễ đọc và có thể thay đổi. |
| **Jetstream live tail / AppView** | Jetstream live tail là luồng sự kiện mới phát sinh; AppView là API đọc thông tin bài đăng/tài khoản hiện có. |

## C. Sáu nghiệp vụ cốt lõi

### C.1. BR1 — Phát hiện chủ đề hoặc hashtag tăng đột biến (trending topics)

**Câu hỏi:** Chủ đề nào đang nổi lên để đội nội dung chuẩn bị bài viết?

- **Đầu vào:** bài đăng, hashtag/chủ đề, tác giả và thời gian; số bài ở cửa sổ hiện tại và mức nền của các cửa sổ trước.
- **Cách đánh giá:** so số bài hiện tại (ví dụ trong 1 giờ) với mức nền (baseline) là trung bình cùng cửa sổ trong 24 giờ hoặc 7 ngày trước. Chỉ xếp hạng khi đủ số bài và số tác giả khác nhau để giảm nhiễu do đăng lặp quá mức (spam); các ngưỡng trong kế hoạch là ví dụ, chưa chốt.
- **Đầu ra:** danh sách chủ đề/hashtag tăng mạnh, số bài hiện tại, mức nền, hệ số tăng, số tác giả; biểu đồ theo phút và các bài làm căn cứ.
- **Quyết định được hỗ trợ:** chọn chủ đề để sản xuất nội dung.

### C.2. BR2 — Theo dõi thương hiệu và cảnh báo biến động (brand monitoring)

**Câu hỏi:** Từ khóa của thương hiệu đang được nhắc đến bất thường không?

- **Đầu vào:** bài đăng, các tương tác liên quan và **watchlist từ khóa/ngưỡng do người dùng đăng ký**.
- **Cách đánh giá:** đếm lượt nhắc đến (mentions) theo phút/giờ, so với mức nền của chính từ khóa đó và phát cảnh báo (alert) khi vượt ngưỡng; ví dụ trong kế hoạch là lớn hơn 3 lần trung bình 24 giờ.
- **Đầu ra:** biểu đồ lượt nhắc đến, tổng tương tác, danh sách cảnh báo và các bài liên quan.
- **Quyết định được hỗ trợ:** điều tra và phản ứng truyền thông kịp thời.

BR1 và BR2 có thể cùng dùng phép đếm theo thời gian và so với mức nền. **BR1 quét các chủ đề để khám phá điều đang nổi; BR2 theo dõi tập từ khóa đã chọn trước để cảnh báo biến động.**

### C.3. BR3 — Xếp hạng bài đăng nổi bật (top posts)

**Câu hỏi:** Bài nào trong một chủ đề và khoảng thời gian đang nhận nhiều tương tác nhất?

- **Đầu vào:** bài đăng, tác giả, chủ đề, ngôn ngữ, thời gian; like, repost, reply, quote và sự kiện xóa tương ứng.
- **Cách đánh giá:** tính điểm tương tác (engagement score) mặc định `like + repost + reply + quote`, mọi hệ số bằng 1; có thể cho người dùng tự nhập trọng số, không tự gán hệ số 2 cho một loại tương tác.
- **Đầu ra:** N bài đứng đầu (Top N), điểm và từng loại tương tác, nội dung, tác giả, thời gian, liên kết bài gốc; lọc theo chủ đề, ngôn ngữ, khoảng thời gian.
- **Quyết định được hỗ trợ:** chọn bài đáng kiểm tra để đưa tin hoặc trích dẫn.

### C.4. BR4 — So sánh hoạt động theo ngôn ngữ (language insights)

**Câu hỏi:** Nhóm bài viết bằng ngôn ngữ nào hoạt động và nhận tương tác nhiều hơn?

- **Đầu vào:** bài đăng có thông tin ngôn ngữ, tác giả, hashtag và các tương tác nhận được.
- **Đầu ra:** theo từng ngôn ngữ, số bài, số tác giả hoạt động, tương tác trung bình mỗi bài, tỷ lệ bài nhận ít nhất một phản hồi và top hashtag.
- **Quyết định được hỗ trợ:** chọn ngôn ngữ/thị trường cần ưu tiên phân tích hoặc sản xuất nội dung.

BR3 xếp hạng **từng bài đăng**; BR4 so sánh **các nhóm bài theo ngôn ngữ**. Ngôn ngữ do ứng dụng của người đăng khai báo nên có thể thiếu hoặc sai; cần hiển thị cả tỷ lệ `unknown`.

### C.5. BR5 — Xác định khung giờ hoạt động cao điểm (best time to post)

**Câu hỏi:** Vào thứ và giờ nào một chủ đề hoặc nhóm ngôn ngữ hoạt động nhiều?

- **Đầu vào:** thời gian đăng bài, thời gian tương tác, chủ đề, ngôn ngữ và múi giờ người dùng chọn.
- **Đầu ra:** bản đồ nhiệt (heatmap) thứ trong tuần × giờ trong ngày, thể hiện số bài và số tương tác; có thể lọc theo chủ đề/ngôn ngữ.
- **Quyết định được hỗ trợ:** chọn khung giờ đăng bài để thử nghiệm.
- **Giới hạn:** cần ít nhất 7 ngày dữ liệu. Giờ có nhiều hoạt động chỉ là căn cứ tham khảo, chưa chứng minh đăng vào giờ đó sẽ nhận tương tác cao hơn.

### C.6. BR6 — Tìm tài khoản có ảnh hưởng theo chủ đề (topic influencers)

**Câu hỏi:** Tác giả nào trong một chủ đề đáng được xem xét để hợp tác?

- **Đầu vào:** bài đăng theo chủ đề, tác giả, các tương tác bài nhận được và số tài khoản khác nhau đã tương tác; thông tin tên tài khoản (handle)/tên hiển thị khi cần.
- **Đầu ra:** danh sách tác giả với số bài, tổng tương tác, tương tác trung bình mỗi bài, số người tương tác khác nhau; có thể sắp xếp theo từng chỉ số và mở bài để kiểm tra.
- **Quyết định được hỗ trợ:** lập danh sách tác giả cần tìm hiểu và liên hệ.
- **Giới hạn:** nhiều tương tác không tự chứng minh tác giả có uy tín hoặc phù hợp thương hiệu; người dùng vẫn cần xem nội dung.

## D. Nguồn dữ liệu đầu vào

### D.1. Dữ liệu công khai từ Bluesky

| Nguồn | Dữ liệu sử dụng | Vai trò |
|---|---|---|
| **Jetstream live tail** | Sự kiện tạo/xóa bài đăng, like, repost; bài đăng còn chứa thông tin reply hoặc quote. Trường cần dùng gồm `did`, `time_us`/`payload.time`, `record.createdAt`, `collection`, `operation`, `rkey`, văn bản, `langs`, hashtag, URI bài được tương tác. | Nguồn chính cho sáu nghiệp vụ. Hệ thống tự lọc hashtag/từ khóa từ luồng bài đăng. |
| **Public AppView `getPosts`** | Metadata bài đích: text, tác giả, giờ tạo, ngôn ngữ và hashtag. | Gom URI tương tác một phút và bổ sung metadata trước khi nạp bảng tương tác; không cộng counter API vào tương tác stream. |
| **Public AppView `getProfiles`** | Handle và tên hiển thị của tác giả. | Hiển thị tác giả ở BR6 khi cần. |

API tìm kiếm `searchPosts` không nằm trong nguồn dữ liệu chính của kế hoạch. Jetstream live tail chỉ cung cấp dữ liệu kể từ lúc bắt đầu thu thập; nếu ngắt quãng, kết quả trong khoảng đó có thể không đầy đủ. Trạng thái truy cập các API nêu trên là **thông tin theo bản kế hoạch, chưa được nhóm kiểm tra trực tiếp**.

### D.2. Dữ liệu do nhóm và người dùng cung cấp

Các cấu hình được tạo/sửa qua ứng dụng và lưu trong **Database ứng dụng riêng của nhóm** (PostgreSQL theo [thiết kế tổng quan](blueskypulse_data_plane/01_overview_vi.md)). Người dùng có thể tạo mục riêng; backend ghi vào Database rồi cung cấp bộ cấu hình đang áp dụng cho processing hoặc query. Đây là nguồn nội bộ, tách với Jetstream/AppView và kho dữ liệu phân tích ClickHouse.

| Dữ liệu | Ai tạo/cung cấp? | Nơi lấy khi sử dụng | Nghiệp vụ sử dụng |
|---|---|---|---|
| `topic_dictionary`: `topic_id`, từ khóa và hashtag dùng làm rule | Nhóm tạo danh mục ban đầu; người dùng có thể tạo/sửa qua ứng dụng. | Backend/processing đọc từ Database ứng dụng theo đợt. | BR1, BR3, BR5, BR6; có thể lọc BR4. Bản BR1 hiện tại mới đếm hashtag. |
| Watchlist thương hiệu/từ khóa và ngưỡng cảnh báo | Nhóm hoặc người dùng, chẳng hạn quản lý thương hiệu/PR. | Processing đọc ID/từ khóa từ Database để khớp; backend/worker đọc ngưỡng khi đánh giá cảnh báo. | BR2. |
| Bộ lọc chủ đề/hashtag, ngôn ngữ, thời gian, múi giờ, Top N | Người dùng ứng dụng. | Request hiện tại; chỉ đọc từ Database nếu người dùng đã lưu bộ lọc. | Các màn hình tương ứng. |
| Trọng số xếp hạng BR3 | Mặc định 1 cho mọi loại; người dùng có thể tùy chỉnh. | Tham số request; Database chỉ khi có chức năng lưu bộ trọng số. | Tính score khi query BR3. |

`topic_id`/`watchlist_id` nhận diện các mục cấu hình đã lưu; processing không tự đặt ID mới cho mỗi bài. Text/hashtag của bài đến từ Bluesky; `topic_ids`/`subject_topic_ids` và danh sách watchlist khớp là kết quả đối chiếu bài với cấu hình Database, không phải field do Bluesky gán.

## E. Dữ liệu đầu ra và giới hạn diễn giải

Sáu đầu ra nghiệp vụ là: **danh sách xu hướng**, **cảnh báo thương hiệu**, **bảng xếp hạng bài đăng**, **so sánh theo ngôn ngữ**, **heatmap khung giờ** và **danh sách tác giả theo chủ đề**. Mỗi số liệu cần cho phép xem bài đăng làm căn cứ và hiển thị khoảng thời gian, múi giờ, số mẫu cùng cảnh báo khi chưa đủ dữ liệu.

Để người dùng diễn giải đúng kết quả, cần lưu ý:

- Số liệu có thể thay đổi khi nhận sự kiện đến trễ hoặc sự kiện xóa; không được tiếp tục hiển thị bài đã xóa trong danh sách kết quả.
- Bài thiếu `langs` thuộc nhóm `unknown`. Chủ đề suy ra từ từ khóa có thể gán sai, nên bộ từ khóa cần được kiểm tra trên mẫu bài.
- Khi mức nền bằng 0, hiển thị số lượng tuyệt đối và ghi hệ số tăng là “không áp dụng”.
- Mọi màn hình cần nêu rõ thời gian dữ liệu thực sự có sẵn và các khoảng gián đoạn thu thập, nếu có.

**Nguồn nội dung:** [Kế hoạch Project BlueskyPulse, phiên bản 0.2.0](blueskypulse_project_plan_vi.md), chủ yếu các mục A–E và G.2–G.3.
