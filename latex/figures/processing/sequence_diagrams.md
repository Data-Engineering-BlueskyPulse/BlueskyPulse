# Sơ đồ trình tự xử lý dữ liệu

## 06. Tra cache và bổ sung metadata bằng AppView

Rút gọn luồng enrichment từ [thiết kế xử lý, mục C.3](../../../docs/processing_system_design_vi.md#c3-enrichment-tương-tác).

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
---
config:
    theme: base
---
sequenceDiagram
    box rgb(192,229,232) Xử lý nguồn
        participant Buffer as EnrichmentBuffer
    end
    box rgb(218,244,239) Metadata bài đích
        participant Cache as Hazelcast
        participant AppView as AppView
    end
    box rgb(192,229,232) Đầu ra
        participant Kafka as Kafka enriched
    end
    Buffer->>Cache: Tra metadata theo URI
    Cache-->>Buffer: Trả metadata tìm thấy
    opt Thiếu metadata
        Buffer->>Buffer: Gom URI trong RAM
        Buffer->>Cache: Tra lại khi đủ nhóm hoặc đến hạn
        Cache-->>Buffer: Trả metadata mới có
        opt Còn URI thiếu
            Buffer->>AppView: getPosts cho tối đa 25 URI
            AppView-->>Buffer: Trả bài đích hoặc lỗi
            Buffer->>Cache: Lưu metadata hợp lệ
        end
    end
    opt Có metadata hợp lệ
        Buffer-)Kafka: Publish tương tác đã bổ sung
    end
```

</div>

## 08. Khởi tạo lượt xử lý theo checkpoint hoặc latest

Rút gọn luồng chọn run và offset từ [thiết kế xử lý, mục C.1](../../../docs/processing_system_design_vi.md#c1-khởi-tạo-lượt-xử-lý-và-latestresume).

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
---
config:
    theme: base
---
sequenceDiagram
    box rgb(192,229,232) Điều phối
        participant CLI as CLI processing
    end
    box rgb(218,244,239) Tiến độ
        participant Files as Checkpoint
    end
    box rgb(192,229,232) Streaming
        participant Spark as Spark Query
        participant Kafka as Kafka
    end
    CLI->>Files: Chọn root của stream
    alt Dùng --checkpoint và có latest-run
        Files-->>CLI: Run gần nhất và manifest
        CLI->>CLI: Kiểm tra manifest
    else Lượt mới hoặc chưa có latest-run
        CLI->>Files: Tạo run và lưu manifest
    end
    CLI->>Spark: Khởi động với checkpoint của run
    Spark->>Files: Đọc tiến độ của run
    alt Có offset đã lưu
        Files-->>Spark: Offset checkpoint
        Spark->>Kafka: Đọc tiếp từ offset đã lưu
    else Chưa có tiến độ
        Spark->>Kafka: Chọn offset theo loại stream<br/>Nguồn raw: latest · Sink enriched: earliest
    end
```

</div>
