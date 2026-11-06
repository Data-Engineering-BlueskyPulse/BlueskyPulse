# 01 — Progress dashboard

**Trạng thái hiện tại: test hoàn tất; anh đã duyệt commit feature 01 và chuyển sang plan feature 02.** Xem [verification](4-verification.md).

## Implement — hoàn tất code

- T1–T6: React/TypeScript/Vite shell, 8 route, unknown route, mobile menu, health loading/success/error/retry, cleanup/timeout và validation response.
- package-lock đã tạo trực tiếp từ npm registry qua Node 22 trên OrbStack; khớp exact version trong manifest, resolved URLs dùng HTTPS. Không dùng registry proxy tạm.
- Thiết kế giữ sidebar navy #0f1b2d, workspace #f4f6f9, surface trắng, accent #1f5fd6 của prototype; font local fallback, không gọi Google Fonts. Nội dung căn trái; business page ghi chưa triển khai, không tạo số giả.
- BuildKit runtime image `blueskypulse-dashboard:local` thành công, exit 0; TypeScript/Vite production build pass. Node/Nginx pin digest, runtime chỉ chứa static assets và config proxy.
- OrbStack `infra-dashboard-1` healthy, frontend ở http://localhost:3000; GET `/` HTTP 200, health API qua Nginx trả đúng JSON.
- Test source đã viết. Chưa chạy Vitest/lint test target; chưa kiểm tra preview trình duyệt 375px/1440px hoặc tương tác retry trực quan. Những kiểm tra này thuộc khâu test sau simplify.

## Simplify — hoàn tất, chờ anh quyết định test

Gom proxy headers và timeout trùng giữa `/api` và `/api/` lên server scope trong nginx.conf; giữ hai location và nguyên URI proxy. Không sửa React/health client, dependency hoặc test source. `nginx -t` với config mới mount readonly trong container tạm: exit 0. Image đang chạy vẫn là bản implement; khâu test sẽ rebuild từ source mới.

## Test — hoàn tất

ESLint/typecheck, Vitest 15/15 và production build pass trên revision sau fix DNS. Chromium Docker đạt desktop/mobile, keyboard/navigation, error/retry và outage thật. Sửa nginx upstream dùng resolve qua Docker DNS vì backend restart đổi IP. Không đổi React hoặc test suite hiện hữu.
