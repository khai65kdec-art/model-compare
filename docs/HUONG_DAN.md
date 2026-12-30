# Model Compare: hướng dẫn nhanh

Xem model Revit đã đổi gì giữa hai lần, rồi nhảy đúng tới chỗ đó trong Revit.

English: [GUIDE.md](GUIDE.md) · Bản PDF: [ModelCompare_HuongDan.pdf](ModelCompare_HuongDan.pdf) · Cần kỹ hơn: [hướng dẫn chi tiết](HUONG_DAN_CHI_TIET.md)

Cho phiên bản 1.9.8 (trong Revit hiện 2.14.17).

## 1. Cài đặt

Chỉ làm một lần. Lần đầu nên đóng Revit trước.

> Phải **Extract All** trước. Bấm file cài ngay bên trong file zip thì không chạy được.

**Bước 1.** Tải file **[Install-ModelCompare.zip](https://github.com/khai65kdec-art/model-compare/releases/latest/download/Install-ModelCompare.zip)**.

**Bước 2.** Bấm chuột phải vào file vừa tải, chọn **Extract All**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/install-1-extract.png" alt="Bấm chuột phải vào file vừa tải, chọn Extract All." width="620">

**Bước 3.** Trong thư mục mới, bấm đúp **Install-ModelCompare**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/install-2-run.png" alt="Trong thư mục mới, bấm đúp Install-ModelCompare." width="620">

**Bước 4.** Thấy dòng **Installed version** là xong, bấm phím bất kỳ để đóng.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/install-3-done.png" alt="Thấy dòng Installed version là xong, bấm phím bất kỳ để đóng." width="620">

**Bước 5.** Mở Revit, nếu được hỏi thì chọn **Always Load**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/install-4-always-load.png" alt="Mở Revit, nếu được hỏi thì chọn Always Load." width="620">

## 2. Xem model đã đổi gì

Chụp trước khi sửa, chụp sau khi sửa, rồi so sánh.

**Bước 1.** Mở model trong Revit, vào tab **Add-Ins**, bấm **Model Compare** để mở trang web.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-1-open-web.png" alt="Mở model trong Revit, vào tab Add-Ins, bấm Model Compare để mở trang web." width="620">

**Bước 2.** Trên trang web, bấm **Snapshots**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-2-snapshots.png" alt="Trên trang web, bấm Snapshots." width="620">

**Bước 3.** Bấm **Take snapshot now** để chụp model, rồi chờ chụp xong.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-3-take.png" alt="Bấm Take snapshot now để chụp model, rồi chờ chụp xong." width="620">

**Bước 4.** Nếu hiện bảng này thì bấm **Start snapshot**. Từ lần chụp thứ hai, chỉ phần đã sửa được đọc lại. Sau khi Sync thì cả model được đọc lại. Muốn đọc lại cả model thì bấm **Read everything again**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-4-start.png" alt="Nếu hiện bảng này thì bấm Start snapshot. Từ lần chụp thứ hai, chỉ phần đã sửa được đọc lại. Sau khi Sync thì cả model được đọc lại. Muốn đọc lại cả model thì bấm Read everything again." width="620">

**Bước 5.** Sửa model trong Revit như bình thường, rồi bấm **Take snapshot now** thêm một lần nữa.

**Bước 6.** Chọn model của bạn, bấm **Latest vs previous**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-5-latest.png" alt="Chọn model của bạn, bấm Latest vs previous." width="620">

**Bước 7.** Bấm **Compare** ở góc dưới.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-6-compare.png" alt="Bấm Compare ở góc dưới." width="620">

**Bước 8.** Bấm một dòng để xem chỗ thay đổi: đỏ là cũ, cam là mới.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-7-change.png" alt="Bấm một dòng để xem chỗ thay đổi: đỏ là cũ, cam là mới." width="620">

> Đang ở trong Revit thì bấm nút **Snapshot** trên tab Add-Ins cũng được, kết quả như nhau.

## 3. Nhảy tới chỗ đó trong Revit

Model cần đang mở trong Revit.

**Bước 1.** Đang chọn một thay đổi, bấm **Jump to Revit**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/jump-1-button.png" alt="Đang chọn một thay đổi, bấm Jump to Revit." width="760">

**Bước 2.** Revit mở đúng chỗ đó và chọn sẵn cấu kiện.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/jump-2-revit.png" alt="Revit mở đúng chỗ đó và chọn sẵn cấu kiện." width="620">

**Bước 3.** Quay lại trang web, bấm **✓ and next** để đánh dấu đã xem và sang chỗ tiếp theo.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/jump-3-next.png" alt="Quay lại trang web, bấm ✓ and next để đánh dấu đã xem và sang chỗ tiếp theo." width="620">

## 4. Xem nhiều model cùng lúc

Ví dụ kiến trúc và kết cấu chung một hình, không cần mở từng file.

**Bước 1.** Trên trang web, bấm **Snapshots**.

**Bước 2.** Trong ô **Team view**, tick model cần xem. Mỗi file link có một dòng riêng, model không tick thì không tải.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/team-1-tick.png" alt="Trong ô Team view, tick model cần xem. Mỗi file link có một dòng riêng, model không tick thì không tải." width="620">

**Bước 3.** Bấm **Open ... together**, các model hiện chung một hình.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/team-2-open.png" alt="Bấm Open ... together, các model hiện chung một hình." width="620">

## 5. Đo khoảng cách

Có ở trang Compare và View.

**Bước 1.** Trên khung 3D, bấm **Measure**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/measure-1-button.png" alt="Trên khung 3D, bấm Measure." width="620">

**Bước 2.** Bấm điểm đầu (vòng xanh), rồi bấm điểm cuối (vòng đỏ). Số đo hiện ở giữa.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/measure-2-points.png" alt="Bấm điểm đầu , rồi bấm điểm cuối . Số đo hiện ở giữa." width="620">

**Bước 3.** Bấm **Esc** để thôi đo. Muốn xóa hết số đo thì bấm **Remove measurements**.

## 6. Kiểm tra va chạm

Tìm chỗ các bộ môn đâm vào nhau.

**Bước 1.** Trên trang web, bấm **Clash**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/clash-1-open.png" alt="Trên trang web, bấm Clash." width="760">

**Bước 2.** Bấm **＋** để thêm model vào đúng dòng: kiến trúc (ARC), kết cấu (CST), cơ điện (MEP).

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/clash-2-add.png" alt="Bấm ＋ để thêm model vào đúng dòng: kiến trúc , kết cấu , cơ điện ." width="620">

**Bước 3.** Bấm **Run clash tests**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/clash-3-run.png" alt="Bấm Run clash tests." width="620">

**Bước 4.** Bấm một dòng để xem hai cấu kiện đâm nhau.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/clash-4-group.png" alt="Bấm một dòng để xem hai cấu kiện đâm nhau." width="620">

## 7. Cập nhật bản mới

Không cần tải lại từ đầu.

**Bước 1.** Trong Revit, bấm **Check for Updates**, rồi chọn cài bản mới.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/update.png" alt="Trong Revit, bấm Check for Updates, rồi chọn cài bản mới." width="760">

## Khi gặp trục trặc

| Bạn thấy | Làm như sau |
|---|---|
| Bộ cài báo Windows đã đánh dấu file | Bấm chuột phải vào file zip, chọn **Properties**, tick **Unblock**, bấm OK, rồi Extract All lại. |
| Máy công ty chặn hoặc bắt chờ quét | Chờ quét xong, hoặc nhờ IT duyệt file. |
| Không thấy Model Compare trong tab Add-Ins | Đóng Revit rồi mở lại, chọn **Always Load** khi được hỏi. Vẫn không có thì chạy bộ cài lại. |
| Vừa cài khi Revit đang mở | Trong Revit bấm **Add-Ins > Model Compare > Reload**. |
| Trang web không nối được với Revit | Mở Revit và model trước, rồi mở trang web bằng nút **Model Compare** trong Revit. |
