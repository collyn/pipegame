# Pipe Master

Game giải đố 3D trên web (Three.js): đi đường ống nước trong căn phòng, từ van tổng tới vòi nước.
Lấy cảm hứng từ thao tác kéo ống của plugin PipeIt (UE5).

## Chạy

```bash
npm install
npm run dev          # http://localhost:5173 (thêm --host để thử trên điện thoại)
npm run check-levels # kiểm tra mọi màn đều giải được (solver + lắp linh kiện + áp lực)
npm run gen-levels   # sinh lại chiến dịch 24 màn vào src/levels.json (~4 phút)
npm run build        # xuất bản tĩnh vào dist/
```

## Deploy (Cloudflare Pages)
Kết nối repo trong Cloudflare Pages với cấu hình:

| Mục | Giá trị |
|---|---|
| Framework preset | None (hoặc Vite) |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node | 22 (đã ghim trong `.nvmrc`) |

`public/_headers` đặt cache dài hạn cho `assets/` (tên file có hash) và texture.

## Cách chơi
- Kéo mũi tên ở đầu ống để kéo dài ống (bước 0,25 m); nhấp mũi tên = +0,25 m. Đổi hướng sẽ tự thêm co nối.
- Ống phải chạy sát tường hoặc trần. Không xuyên vật cản, không cắt chính nó.
- Giới hạn: số mét ống, số co nối, áp lực tối thiểu tại vòi
  (mất 0,06 bar/m, 0,1 bar/co, 0,098 bar/m leo cao).
- Nhấp vào đoạn ống thẳng để lắp linh kiện: **chạc T** (rẽ nhánh, −0,15 bar ở nhánh rẽ),
  **van khóa** (−0,05 bar), **đồng hồ nước** (−0,1 bar), **bơm tăng áp** (+1,2 bar cho phía sau).
- Màn thoát nước: không được đi lên, mỗi 2 m ngang phải hạ xuống.
- Đi ống âm (`conceal` trong level): ở phòng đã hoàn thiện (nhà tắm, WC, bếp, văn phòng…) có thể kéo ống vào
  **tường**, **sàn** hoặc **trần giả** tùy màn; cửa, cửa sổ, tủ, dầm… vẫn chặn. Ống âm hiện thành vệt vữa/láng mới
  trên bề mặt (nhìn thấy ống khi tường bị cắt), chỗ ống chui vào tường có nắp chụp, van/đồng hồ/bơm âm tường có
  ô thăm. Vòi xả tự đổi kiểu lắp: bắt vào tường nếu ống đến trong tường, trên giá đỡ nếu ống đến lộ.
  Ống lộ ra ngoài bị tính vào điểm: 3 sao cần ≤ số mét ống lộ của lời giải tham chiếu (solver ưu tiên đi âm).
  Phòng kỹ thuật, tầng hầm, xưởng, trạm rửa xe và màn thoát nước vẫn đi nổi.
- 24 màn khó dần (màn 1–5 làm tay, 6–24 sinh tự động có kiểm chứng), mở khóa tuần tự; `?all` trên URL để mở hết.
- Xưởng tự do: không giới hạn, đổi vật liệu ống (PVC, PPR, đồng, thép), chụp ảnh.
- Phím: Ctrl+Z/Backspace hoàn tác · R làm lại · H gợi ý · M chọn màn · Space mở nước.
- Mobile: chạm mũi tên/ống như trên, 1 ngón xoay, 2 ngón thu phóng/di chuyển; giao diện tự thu gọn, tắt GTAO cho nhẹ.

Texture tường/sàn/trần: Poly Haven (CC0), xem `public/textures/LICENSE.txt`.

## Cấu trúc
| File | Nội dung |
|---|---|
| `src/logic.ts` | Lưới, va chạm, mạng ống nhiều nhánh, linh kiện, áp lực, luật thoát nước, solver (Dijkstra) |
| `src/levels.ts` | Màn làm tay (1–5) và xưởng tự do |
| `src/levels.json` | Chiến dịch đầy đủ (sinh bởi `scripts/gen-levels.ts`) |
| `src/audio.ts` | Âm thanh tổng hợp bằng WebAudio |
| `src/room.ts` | Dựng phòng, đèn, vật cản, van tổng, bồn rửa/vòi |
| `src/pipeMesh.ts` | Mesh ống: đoạn thẳng, co 90°, măng-sông, giá đỡ, chạc T, van/đồng hồ/bơm; giải phóng bộ nhớ GPU |
| `src/water.ts` | Nước chảy trong ống (shader) và dòng nước ở vòi (hạt) |
| `src/textures.ts` | Texture quét (Poly Haven) + PBR sinh thủ tục dự phòng |
| `src/icons.ts` | Bộ icon SVG của HUD |
| `src/style.css` | Giao diện HUD kiểu xưởng cơ khí, bố cục mobile |
| `src/main.ts` | Renderer, hậu kỳ (GTAO, bloom), gizmo kéo ống, HUD, cảm ứng, vòng lặp game |
