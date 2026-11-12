# Rà soát nghiệp vụ BlueskyPulse

Ngày rà soát: 2026-10-30. Mục đích: làm rõ người dùng dùng kết quả để làm gì, số liệu thực sự có nghĩa gì và điều kiện để chấp nhận từng chức năng.

**Kết luận:** thiết kế hiện có đủ hướng để xây công cụ quan sát thảo luận trên tập dữ liệu Bluesky đã thu thập. Chưa đủ căn cứ để gọi sản phẩm là công cụ phát hiện xu hướng, cảnh báo thương hiệu, chọn giờ đăng tối ưu hoặc đánh giá sức ảnh hưởng hoàn chỉnh. Cần hoàn thiện ngữ nghĩa chỉ số và bằng chứng dữ liệu trước khi đưa các lời hứa đó vào sản phẩm.

## 1. Phạm vi và căn cứ rà soát

Tài liệu dùng [01 — Tổng thể](01_overview_vi.md), [02 — Thu thập](02_ingestion_vi.md), [03 — Xử lý](03_processing_vi.md), [04 — Phục vụ](04_serving_vi.md) và [đề xuất visualization](visualization.md). Các file 01–04 tự ghi là thiết kế đề xuất; SQL trong 04 chưa được xác nhận chạy trên ClickHouse.

Đã có một lần kiểm tra 1.000 message Kafka local và metadata của bài người dùng cung cấp: [kết quả quan sát](examples/visualization_observation_20261030.json), [diễn giải từ JSON đến biểu đồ](visualization.md#a-đã-kiểm-tra-được-gì-từ-dữ-liệu-thật). Đây là kiểm tra hình dạng dữ liệu trên một mẫu thuận tiện; không chứng minh độ phủ toàn mạng hay nghiệm thu các chỉ số BR.

File `blueskypulse_business_data_vi.md` được 01/04 dẫn làm yêu cầu gốc nhưng không có trong checkout hoặc lịch sử Git cục bộ đã kiểm tra theo tên file. Vì vậy, đây là rà soát yêu cầu **tái dựng từ tài liệu thiết kế**, chưa phải xác nhận đầy đủ với bản yêu cầu gốc.

Bổ sung ngữ cảnh từ [PR #10](https://github.com/Data-Engineering-BlueskyPulse/BlueskyPulse/pull/10), tại commit `80de948e37352acce52d55a1eca49fdeff346f7d`, chưa gộp vào HEAD `dd29891` khi rà soát. [Thiết kế collector tại commit này](https://github.com/Data-Engineering-BlueskyPulse/BlueskyPulse/blob/80de948e37352acce52d55a1eca49fdeff346f7d/docs/02a_collector_design_vi.md) mô tả thu thập realtime/backfill; chuẩn hóa, tổng hợp và L4 vẫn nằm ngoài phần collector đã làm.

Ba mức cần phân biệt khi đọc:

- **Đã có mô tả:** công thức hoặc nguồn dữ liệu được quy định trong thiết kế, chưa đồng nghĩa tính năng đã chạy.
- **Còn thiếu:** yêu cầu chưa có dữ liệu, công thức hoặc cách xử lý nhất quán.
- **Đề xuất:** hướng sản phẩm hoặc tiêu chí nghiệm thu trong bản rà soát này, cần thống nhất trước khi trở thành cam kết.

## 2. Sản phẩm phục vụ ai và quyết định nào?

Mục tiêu trong [01/A](01_overview_vi.md#a-mục-tiêu-và-phạm-vi) là theo dõi thảo luận, nhận biết biến động và tìm bài/tác giả để người dùng xem xét. Các nhóm người dùng dưới đây là **giả định đề xuất**, chưa có bằng chứng phỏng vấn hoặc xác nhận ưu tiên trong repo.

| Nhóm người dùng đề xuất | Việc cần làm | Giá trị kỳ vọng |
|---|---|---|
| Người phụ trách nội dung/cộng đồng | Theo dõi chủ đề, tìm bài đáng đọc, xem khung hoạt động | Giảm thời gian tìm kiếm thủ công; chọn nội dung để đọc hoặc tham gia thảo luận |
| Người theo dõi thương hiệu | Quản lý từ khóa, kiểm tra lượng nhắc đến và mở bài liên quan | Phát hiện thay đổi cần điều tra; xác định bài cần xem xét |
| Người phân tích cộng đồng | So sánh ngôn ngữ và tác giả trong một chủ đề | Tìm nhóm/tác giả để nghiên cứu sâu hơn, có số liệu và phạm vi rõ ràng |

Luồng sử dụng cốt lõi nên là: chọn phạm vi → xem thay đổi/xếp hạng → mở số liệu thành phần và bài làm căn cứ → tự quyết định hành động. Một biểu đồ không mở được căn cứ chỉ hoàn thành bước quan sát.

Chưa có yêu cầu được chứng minh cho phân tích cảm xúc, phạm vi tiếp cận, lượt xem, chuyển đổi, ROI hoặc kết luận nhân quả. Không suy ra các chỉ số này từ like/repost/reply/quote. “Nhiều tương tác” cũng không tự nói nội dung tích cực hay tiêu cực.

## 3. Sáu nghiệp vụ và khoảng trống chính

| BR | Câu hỏi và hành động của người dùng | Giá trị | Chỉ số có trong thiết kế | Khoảng trống cần giữ rõ |
|---|---|---|---|---|
| BR1 | Chủ đề/hashtag nào có nhiều bài mới? Chọn nhãn để xem diễn biến | Nhận biết mức thảo luận | Số post-create theo nhãn, phút/giờ | Chưa có growth, phát hiện trend hoặc tác giả distinct |
| BR2 | Watchlist thay đổi ra sao? Mở bài để kiểm tra | Theo dõi nhắc đến | Biến động mention ròng; số hiện hành có điều kiện | Processing và rollup chưa thống nhất; chưa có cảnh báo |
| BR3 | Bài nào nhận tương tác trong khoảng chọn? Mở bài nổi bật | Ưu tiên nội dung cần đọc | Bốn loại tương tác và score | Thiếu một số bộ lọc; chưa có bằng chứng phản ánh toàn mạng |
| BR4 | Ngôn ngữ nào hoạt động và nhận phản hồi nhiều? So sánh nhóm | Hiểu khác biệt trong tập quan sát | Bài mới, bài/tác giả có hoạt động, tương tác, tỷ lệ, hashtag | Cần giải thích mẫu số, `unknown` và thiên lệch do bổ sung bài đích |
| BR5 | Khung thứ–giờ nào thường nhiều hoạt động? Xem các ngày đóng góp | Chọn thời điểm theo dõi/thử nghiệm | Trung bình bài mới/tương tác mỗi lần quan sát đủ | Thiếu nguồn độ phủ; không chứng minh giờ đăng tối ưu |
| BR6 | Ai hoạt động/nhận tương tác trong topic? Xem tác giả | Lập danh sách để nghiên cứu | Bài mới, tương tác mới, tài khoản tương tác distinct | Không có trung bình tương tác/bài hoặc điểm ảnh hưởng tổng quát |

## 4. BR1 — Quan sát chủ đề và hashtag

Theo [04/B](04_serving_vi.md#b-br1--đếm-post-theo-tag-và-topic-ở-mức-phút-và-giờ), số đếm phản ánh **bài mới được quan sát**, không phải số bài hiện còn tồn tại. Một bài có nhiều nhãn được tính một lần trong từng nhãn; không cộng các nhãn thành tổng toàn tập.

Phần đủ rõ để xây trước là chuỗi thời gian và Top nhãn theo số bài mới. Tên “xu hướng” nếu sử dụng cần giải thích rằng đây là diễn biến lượng bài; tổng cao chưa chứng minh tăng trưởng nhanh. Đếm tác giả khác nhau không thể khôi phục từ rollup chỉ giữ số bài.

**Tiêu chí nghiệm thu đề xuất:**

- Ba bài mới có hashtag `ai`, trong đó một bài ghi `ai` hai lần, cho kết quả 3; update/delete không làm tăng/giảm số bài mới theo thiết kế hiện tại.
- Một bài thuộc hai topic đóng góp 1 cho mỗi topic. Giao diện không báo “2 bài duy nhất” từ tổng hai nhóm.
- Nếu bổ sung growth: kỳ trước 10, kỳ hiện tại 15 cho +50% khi hai kỳ có cùng độ dài/phạm vi/độ phủ; kỳ trước bằng 0 hiện “Chưa có nền so sánh”, không hiện phần trăm vô hạn. Đây là công thức đề xuất, chưa có query được xác nhận.

**Cần chốt sau:** cửa sổ so sánh, ngưỡng số bài tối thiểu, định nghĩa trend và mức ưu tiên chỉ số distinct tác giả.

## 5. BR2 — Watchlist và cảnh báo

Mention ở đây là một bài khớp một watchlist; khớp ba keyword trong cùng watchlist vẫn chỉ là một mention. Đây là khớp nội dung theo rule, chưa chứng minh bài nói đúng về thương hiệu khi từ khóa có nhiều nghĩa.

[03/C](03_processing_vi.md#c-nội-dung-bài-và-database--record-kiểm-tra-watchlist) chỉ phát kết quả khớp dương tính và giữ thao tác bài nguồn. [04/A](04_serving_vi.md#a-các-bảng-thấp-nhất--mỗi-bảng-một-loại-record-chuẩn-hóa) và [04/C](04_serving_vi.md#c-br2--tổng-hợp-mention-của-watchlist-theo-phút-và-giờ) lại cần bản ghi **thêm/rút đóng góp**. Nếu bài sửa thành không khớp hoặc bị xóa, luồng 03 hiện chưa phát đủ thông tin để rollup 04 rút mention. Đây là chỗ chưa thống nhất cần giải quyết trước nghiệm thu BR2.

Biến động ròng, số lượt thêm và số mention hiện hành là ba câu hỏi khác nhau. Một giờ có 10 lượt thêm, 8 lượt rút cho delta `+2`; không dùng `+2` để gọi là 2 mention mới hoặc làm ngưỡng cảnh báo dựa trên lượt thêm. Rollup hiện tại không tách ngược được 10 và 8.

**Tiêu chí nghiệm thu đề xuất:**

- Bài P khớp rồi sửa nhưng vẫn khớp: số hiện hành vẫn 1. P ngừng khớp: rút 1; xóa P sau đó không rút thêm lần nữa.
- Có 20 mention trước cửa sổ, trong cửa sổ delta +2: hiện hành là 22 khi số dư/lịch sử đã xác nhận. Không biết số dư thì chỉ hiển thị delta.
- Delete thiếu lần thêm tương ứng làm tổng âm: báo chưa nhất quán; không ép thành 0 và coi là kết quả hợp lệ.
- Trước khi bật cảnh báo, phải có chỉ số kích hoạt, baseline, ngưỡng, khoảng nghỉ và bài căn cứ. Ví dụ rule giả định “≥10 lượt thêm/giờ và ≥2 lần baseline”: 10 lượt thêm, baseline 4 đạt; chỉ biết delta +2 chưa đủ để đánh giá.

**Còn thiếu:** lượt thêm/rút tách riêng, cảnh báo được lưu và chống lặp, tổng tương tác của bài khớp, bộ lọc ngôn ngữ, danh sách bài và kiểm tra chất lượng keyword.

## 6. BR3 — Bài nổi bật trong cửa sổ tương tác

[04/D](04_serving_vi.md#d-br3--xếp-hạng-bài-theo-chủ-đề-và-hashtag) xếp bài theo tương tác **phát sinh trong khoảng chọn**, gồm cả bài được tạo từ trước. Mặc định mỗi like/repost/reply/quote có trọng số 1. Đây là cách xếp hạng có thể kiểm tra, không phải điểm chất lượng nội dung.

**Tiêu chí nghiệm thu đề xuất:**

- Bài P nhận 10 like, 3 repost, 2 reply, 1 quote trong cửa sổ: score mặc định 16. Đổi trọng số reply thành 2 cho score 18, các số lượt thô giữ nguyên.
- Bài cũ nhận 5 tương tác hôm nay vẫn vào bảng hôm nay. Bài mới hôm nay nhưng chỉ nhận tương tác ngoài cửa sổ không được cộng các lượt đó.
- Bảng có nội dung/tác giả hoặc URI/DID dự phòng, bốn số thành phần và liên kết bài; mất metadata hiển thị không làm biến mất số liệu hợp lệ.

Chỉ bật phạm vi toàn tập, một topic hoặc một hashtag theo rollup tương ứng. Chưa bật lọc ngôn ngữ, giờ tạo bài, giao topic + hashtag hoặc giao nhiều nhãn. BR3 tính cả tương tác của chính tác giả; cần hiển thị quy ước khi so với BR6.

## 7. BR4 — So sánh hoạt động theo ngôn ngữ

Theo [04/E](04_serving_vi.md#e-br4--so-sánh-hoạt-động-theo-ngôn-ngữ-ở-mức-phútgiờ), mẫu số của tỷ lệ là **bài có hoạt động**: bài tạo mới hoặc nhận tương tác trong cửa sổ. “Tác giả có hoạt động” là tác giả của những bài này, không phải người bấm like/repost.

Tương tác trung bình = tổng tương tác / số bài có hoạt động. Tỷ lệ phản hồi = số bài có ít nhất một reply hoặc quote / số bài có hoạt động. Like/repost không đủ để coi là phản hồi. Những tỷ lệ này không đo xác suất một bài vừa đăng sẽ thành công.

**Tiêu chí nghiệm thu đề xuất:**

- Cửa sổ có bài mới P không tương tác; bài cũ Q nhận 2 like và 1 reply: bài mới = 1, bài có hoạt động = 2, tương tác = 3, trung bình = 1,5, tỷ lệ phản hồi = 50%.
- Q xuất hiện trong ba phút vẫn chỉ là một bài có hoạt động trong cả cửa sổ. Tính tỷ lệ sau khi gộp tập bài; không cộng distinct hoặc lấy trung bình các tỷ lệ từng phút.
- Không có mẫu số thì trả `null`/“Chưa đủ dữ liệu”. Bài có metadata nhưng thiếu ngôn ngữ thuộc `unknown`; chưa lấy được bài đích là tương tác đang chờ, không chuyển thành `unknown` để cộng tạm.

[03/A](03_processing_vi.md#a-l1--record-bài-đăng) lấy mã ngôn ngữ đầu tiên và phần chính của khai báo bài. Đây không phải nhận diện ngôn ngữ bằng mô hình, cũng không xác định quốc gia người dùng. Nên giữ `unknown` mặc định và cho biết tỷ trọng của nhóm này khi so sánh.

L4 bổ sung bài đang nhận tương tác, nên tập bài biết được có thiên lệch về hoạt động. Cần nêu rõ đây là dữ liệu quan sát của dự án; chưa suy kết quả thành so sánh đại diện cho toàn mạng. BR4 tính cả self-engagement; không có lọc topic, còn bảng ngôn ngữ–hashtag chỉ đủ cho Top hashtag theo bài có hoạt động.

## 8. BR5 — Khung giờ hoạt động

[04/F](04_serving_vi.md#f-br5--dùng-lại-rollup-để-tìm-khung-giờ-hoạt-động-cao-điểm) yêu cầu ít nhất 7 ngày, quy đổi múi giờ rồi tính trung bình theo thứ × giờ. Cần số lần quan sát đủ (`covered_occurrences`) để tránh khung giờ được thu thập lâu hơn tự đứng đầu.

**Tiêu chí nghiệm thu đề xuất:**

- Hai thứ Hai 20–21h có 8 và 12 bài, 20 và 40 tương tác; cả hai lần đủ dữ liệu: trung bình 10 bài, 30 tương tác, số lần quan sát = 2.
- Lần thứ ba bị gián đoạn: loại cả số đếm lẫn lần quan sát khỏi trung bình. Một giờ thu thập đủ và không có hoạt động phải góp 0 vào tử số và 1 vào mẫu số.
- Chưa có lần quan sát đủ thì ô là `null`; khoảng dưới 7 ngày không có xếp hạng chính thức. Chưa xác nhận coverage thì không suy “đủ” từ việc rollup có dòng.
- Đổi múi giờ làm đổi ô thứ–giờ. Nếu chỉ triển khai bucket giờ, chưa bật múi giờ lệch 30/45 phút; muốn hỗ trợ cần dùng dữ liệu phút theo thiết kế.

Nên gọi màn hình “Khung giờ hoạt động”. Có thể dùng để chọn thời gian theo dõi hoặc đặt giả thuyết thử nghiệm nội dung; chưa được gọi là “giờ đăng tối ưu”. Bảy ngày là điều kiện tối thiểu, không bảo đảm mẫu đủ ổn định hoặc đại diện.

## 9. BR6 — Tác giả theo chủ đề

[04/G](04_serving_vi.md#g-br6--bài-mới-và-tương-tác-mới-theo-tác-giả-chủ-đề) trả số bài mới, tương tác mới nhận được và số DID tương tác khác nhau trong một topic. Người nhận tương tác là tác giả được xếp hạng. Riêng BR6 loại self-engagement.

**Tiêu chí nghiệm thu đề xuất:**

- Tác giả A nhận 2 like từ B và 1 reply từ C: tương tác = 3, tài khoản tương tác distinct = 2; thêm 1 like của A trên bài của A không đổi hai chỉ số BR6.
- B tương tác trong nhiều phút vẫn chỉ là một tài khoản distinct trên cả cửa sổ. Một người có nhiều DID không được khẳng định là nhiều người ngoài đời khác nhau.
- A có 0 bài mới nhưng bài cũ nhận 5 tương tác: vẫn hiển thị 0 bài mới và 5 tương tác. Không chia 5/0 hoặc gọi tỷ lệ này là tương tác trung bình mỗi bài.

Chưa có mẫu số phù hợp cho chỉ số tương tác trung bình/bài; nếu cần phải xác định tập bài riêng. Không gọi thứ hạng hiện tại là sức ảnh hưởng toàn diện. Chưa có lọc ngôn ngữ, phân rã loại tương tác hoặc nút bật self trong rollup BR6.

## 10. Cấu hình nào người dùng thực sự được chọn?

“Có nguồn thiết kế” trong bảng sau nghĩa là rollup có chiều dữ liệu tương ứng; chưa xác nhận API/UI đã triển khai. Chi tiết biểu đồ nằm trong [visualization](visualization.md).

| Màn hình | Cấu hình xem có nguồn thiết kế | Chưa bật nếu chưa bổ sung nguồn/query |
|---|---|---|
| BR1 | Hashtag hoặc topic, nhãn, thời gian, phút/giờ; Top N cần query xếp hạng | Ngôn ngữ, distinct tác giả, growth/trend chưa chốt |
| BR2 | Một watchlist, thời gian, phút/giờ, sau khi sửa contract | Ngôn ngữ, cảnh báo, stacked thêm/rút |
| BR3 | Toàn tập hoặc một topic hoặc một hashtag; thời gian tương tác, Top N, trọng số | Ngôn ngữ, thời gian tạo bài, giao nhiều nhãn |
| BR4 | Ngôn ngữ hiển thị, thời gian, phút/giờ, chỉ số, Top hashtag, hiện/ẩn unknown | Topic; dùng hashtag lọc lại toàn bộ KPI |
| BR5 | Một trong toàn tập/ngôn ngữ/hashtag/topic; ≥7 ngày; múi giờ; chỉ số | Kết hợp các chiều; xếp hạng khi thiếu coverage |
| BR6 | Một topic, thời gian, Top N, chỉ số xếp hạng, phút/giờ khi xem chi tiết | Ngôn ngữ, loại tương tác, bật self, trung bình/bài |

Cấu hình xem chỉ đổi truy vấn. Danh mục topic và watchlist là **cấu hình phân loại** dùng lúc xử lý; thay keyword không tự sửa số lịch sử. Cần ghi thời điểm/phiên bản rule có hiệu lực và phạm vi áp dụng, hoặc yêu cầu xử lý lại lịch sử. Không đặt bộ lọc toàn cục rồi âm thầm bỏ qua ở một số màn hình.

## 11. Điều kiện chung để người dùng tin và kiểm tra kết quả

| Điều kiện nghiệp vụ | Tiêu chí nghiệm thu đề xuất | Khoảng trống hiện tại |
|---|---|---|
| Một sự kiện không được tính nhiều lần | Cùng dữ liệu vào qua realtime và backfill vẫn cho cùng số liệu như nhận một lần | 03/04 chưa chốt dedup/replay; nguồn raw có thể trùng |
| Đúng thời điểm | Like lúc 09:05 được bổ sung metadata lúc 10:00 vẫn thuộc 09:05; `[from,to)` loại sự kiện đúng tại `to` | Cần kiểm chứng dữ liệu đến muộn; chưa có snapshot as-of |
| Tách 0 khỏi thiếu dữ liệu | Giờ đủ dữ liệu không hoạt động = 0; giờ mất thu thập = thiếu/partial | Chưa có contract coverage từ đầu đến cuối |
| Bổ sung bài đích không bịa lịch sử | Bài lấy từ L4 không tăng số post-create; counter AppView không cộng vào lượt stream | PR #10 chưa có L4; tương tác thiếu metadata có thể chưa vào kết quả |
| Kết quả có căn cứ | Mở từ chỉ số tới bài/URI phù hợp cùng phạm vi; xem được lý do khớp watchlist và số thành phần | Rollup đếm không đủ trả danh sách; cần truy vấn dữ liệu chi tiết |
| Nhãn nhất quán qua thời gian | Cùng URI có ngôn ngữ/nhãn nhất quán; đổi rule nêu rõ bắt đầu từ đâu | Quản lý phiên bản rule và tái phân loại chưa chốt |
| Phạm vi và độ mới minh bạch | Hiện khoảng dữ liệu, thời điểm cập nhật, phần đang chờ; lỗi không giả thành kết quả rỗng | Chưa có API nghiệp vụ và cam kết độ trễ đã đo |

BR1/BR3/BR4/BR6 theo [04/H](04_serving_vi.md#h-cách-cập-nhật-các-bảng-rollup) đếm create quan sát được, không điều chỉnh update/delete; cần thống nhất cách gọi với mô tả “trạng thái hiện hành” rộng hơn trong 01. BR2 có ngữ nghĩa rút đóng góp riêng. Không dùng một nhãn “số hiện tại” chung cho hai loại số liệu.

Khi kiểm tra độ phủ/khử trùng, cần nhớ `seq` là cursor theo từng instance và có thể nhảy số. Không suy khoảng gián đoạn chỉ từ seq thiếu liên tiếp hoặc gộp các host chỉ bằng số seq; cần nguồn định danh và phạm vi thu thập đi kèm. Đây là ràng buộc của [Jetstream chính thức](https://github.com/bluesky-social/jetstream/blob/main/docs/README.md#2-architecture-overview), chưa được giải quyết đầy đủ bởi schema chuẩn hóa hiện tại.

PR #10 bổ sung backup raw qua Kafka Connect vào MinIO theo [cấu hình backup](https://github.com/Data-Engineering-BlueskyPulse/BlueskyPulse/blob/80de948e37352acce52d55a1eca49fdeff346f7d/infra/connect/raw-backup-s3.json); đây là khả năng giữ dữ liệu để truy vết/xử lý lại, chưa chứng minh lịch sử đầy đủ hoặc số liệu BR chính xác. [Tài liệu hạ tầng](https://github.com/Data-Engineering-BlueskyPulse/BlueskyPulse/blob/80de948e37352acce52d55a1eca49fdeff346f7d/infra/README.md) còn để bảng đo thực tế là TBD. Các con số dung lượng/tốc độ ước tính không phải KPI sản phẩm hay bằng chứng đã đạt hiệu năng.

## 12. Ưu tiên và quyết định cần thống nhất tiếp

| Ưu tiên đề xuất | Kết quả cần có | Lý do |
|---|---|---|
| P0 — Độ tin cậy | Chốt đơn vị đếm, dedup, event_time, coverage, L4, phạm vi rule; sửa bất nhất BR2 | Sai số nền sẽ làm mọi bảng xếp hạng và cảnh báo mất giá trị |
| P1 — Quan sát có căn cứ | BR1 số bài; BR3 Top bài; BR4 so sánh; BR6 tác giả, kèm giải thích và đường mở căn cứ | Bốn nhóm có chỉ số được mô tả rõ nhất; ưu tiên được việc quan sát |
| P2 — So sánh và theo dõi | BR1 growth; BR5 sau ≥7 ngày và coverage; BR2 mention sau khi đồng bộ contract | Mỗi tính năng phụ thuộc điều kiện dữ liệu bổ sung |
| P3 — Cảnh báo và chỉ số nâng cao | BR2 cảnh báo; distinct tác giả BR1; trung bình/bài BR6 nếu còn cần | Cần chốt ý nghĩa, kiểm tra nhiễu và bổ sung dữ liệu phù hợp |

Thứ tự trên là đề xuất cho bản đầu tiên phục vụ quan sát. Nếu người dùng chính là người theo dõi thương hiệu thì BR2 cần được nâng ưu tiên sau P0; không nên trình bày thứ tự này như roadmap đã được duyệt.

Những quyết định cần xác nhận ở vòng nghiệp vụ tiếp theo:

1. Nhóm người dùng ưu tiên và hành động cụ thể sau khi mở dashboard; lấy một tình huống sử dụng thật làm chuẩn nghiệm thu.
2. Phạm vi thu thập nào đủ cho tình huống đó; lịch sử tối thiểu, mức trễ chấp nhận được và cách công bố thiếu dữ liệu.
3. “Xu hướng” là lượng bài, tốc độ tăng hay độ rộng tác giả; “mention” ưu tiên số hiện hành hay lượt mới; cảnh báo cần kích hoạt hành động nào.
4. Sửa topic/watchlist áp dụng từ thời điểm nào, có xử lý lại lịch sử không và ai được thay rule; cách giải thích số trước/sau thay đổi.
5. Mức dữ liệu căn cứ cần mở được, và cách đánh giá khả năng dùng được: người dùng tìm đúng bài/tác giả và giải thích được vì sao kết quả xuất hiện.

Các ví dụ nghiệm thu trong tài liệu này là dữ liệu giả định để kiểm tra ý nghĩa; không phải số đo trên Bluesky. Bản đầu tiên nên được đánh giá bằng khả năng trả lời đúng câu hỏi trong phạm vi công bố, trước khi đặt mục tiêu tăng tương tác hoặc hiệu quả kinh doanh chưa có cơ sở đo.
